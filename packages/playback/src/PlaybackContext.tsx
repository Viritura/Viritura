/**
 * PlaybackContext — state management for audio playback.
 *
 * Holds playback status, playhead position, tempo, volume, metronome,
 * loop region, and sound library status. Provides actions for transport
 * controls, tempo/volume adjustment, and library management.
 *
 * Follows the DocumentContext pattern: separate state/actions contexts
 * with useMemo for minimal re-renders. Uses useReducer for complex state.
 *
 * Integration with DocumentContext: when the score changes, MidiTimeline
 * regeneration is debounced (100ms) to avoid thrashing during rapid edits.
 * The playhead position is preserved across score updates when possible.
 */

/* eslint-disable max-lines -- transport-provider shell after extracting the VST
   sub-concepts to sibling files (vstTransport interface, vstCoordination helpers:
   computeViewPartFilter / collectVstAssignments / prepareVstOwnedParts). The
   remainder is cohesive in-component React wiring — ~30 refs/state, the sampler
   build, and the play/pause/stop/seek transport callbacks — that can't move to
   siblings without breaking react-hooks/exhaustive-deps (a hook-returned ref is
   not recognized as stable) or duplicating the filter call across sites. */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import { CHORDS_PART_ID, type ChordSymbol, type Score } from "@viritura/core";
import { trackDeferredWork, whenEditsPresented } from "@viritura/renderer";
import { toast } from "sonner";
import { dispatchPlayback, getPlaybackSnapshot, setPlaybackActions } from "./usePlayback";
import {
  DEFAULT_VOLUME,
  SCORE_CHANGE_DEBOUNCE_MS,
  TIMELINE_REGEN_IDLE_TIMEOUT_MS,
  type PartPatchInfo,
  type PlaybackActions,
  type PlaybackState,
} from "./playbackReducer";
import { applyPartLevel, applySectionLevels, recomputeSectionGain, type PartLevelRefs } from "./partLevels";
import {
  applyNativeMixer,
  applySamplerSettings,
  audioExportSettings,
  createMixerSettings,
  setEnsembleLayersEnabled,
} from "./mixerSettings";
import {
  applyDetuneSpread,
  buildEqColorBuses,
  buildSectionSynths,
  createPartSampler,
  groupPartsBySection,
  selectDrumKitProgram,
  warmUpSectionSynths,
  type SectionEntry,
} from "./playbackSamplerHelpers";
import {
  requireSf2Sound,
  resolvePartSounds,
  resolveScorePlaybackParts,
  resolvePreviewSound,
  previewSampler,
  type PlaybackPreviewPosition,
} from "./soundProfileRuntime";
import type { VstTransport, VstPreparePlan } from "./vstTransport";
import {
  collectSf2Assignments,
  collectVstAssignments,
  computeViewPartFilter,
  prepareVstOwnedParts,
} from "./vstCoordination";
import type { SoundProfileRegistry } from "@viritura/sound-profiles";
import {
  PlaybackEngine,
  SpatialNode,
  setListenerPosition as setSpatialListener,
  DEFAULT_LISTENER_POSITION,
  ReverbEngine,
  REVERB_PRESETS,
  Metronome,
} from "@viritura/audio";
import type {
  ISampler,
  MidiTimeline as EngineMidiTimeline,
  PlayheadResolver,
  ClickEvent,
  SpatialPosition,
  ReverbPreset,
  OrchestraSection,
} from "@viritura/audio";
import { usePercussionPreview } from "./usePercussionPreview";
import { useMelodicPreview } from "./useMelodicPreview";
import {
  createTimelineCache,
  getChordPlaybackPart,
  type MidiTimeline as ScoreMidiTimeline,
  type TimelineCache,
} from "@viritura/midi";
import { buildClickTrack, countInLeadSeconds } from "./clickTrack";
import type { ClickSessionSource } from "./clickSession";
import { getMetronomeSound, subscribeMetronomeSound } from "./metronomeSettingsStore";
import { createPlayheadResolver, sourceMeasureBeatToSeconds, type ScorePosition } from "./playheadResolver";
import {
  pendingStartAfterRegeneration,
  requirePlayableTimeline,
  reresolvePendingStart,
  resolveTransportStart,
  type PendingPlaybackStart,
} from "./transportStart";
import type { SoundfontLoader } from "./soundfont";
import { useSoundfontBuffer } from "./useSoundfontBuffer";
import { createPublishedChordPreview } from "./chordPreview";
import { createMixerIdentity, playbackPartIds } from "./mixerIdentity";
import { applyMasterVolume } from "./masterVolume";
import { createScorePlaybackTimeline } from "./playbackTimeline";
import { laneIdsByPart, samplerGraphKey, samplerGraphServes, type SamplerGraphKey } from "./samplerSignature";
import {
  AIR_EQ_FREQUENCY,
  LIMITER_ATTACK_SECONDS,
  LIMITER_KNEE_DB,
  LIMITER_RELEASE_SECONDS,
  sectionListenerDistance,
  sectionPredelaySeconds,
  sectionReverbSend,
} from "./mixChain";

// ═══════════════════════════════════════════
// Provider
// ═══════════════════════════════════════════

interface PlaybackProviderProps {
  /** Optional score for timeline regeneration. */
  score?: Score | null;
  /** Restrict authored instruments to these IDs; global harmony still accompanies the view. */
  visiblePartIds?: string[];
  /**
   * Available sound profiles for part→source resolution. Compose the user's VST
   * instrument profiles with VirituraSounds so VST assignments resolve; defaults
   * to the built-in VirituraSounds-only registry.
   */
  soundProfileRegistry?: SoundProfileRegistry;
  /**
   * Optional native VST transport (desktop only). When present, parts assigned
   * to a configured VST slot play through the in-process VST3 host in lockstep
   * with the SF2 engine, and their SF2 fallback voices are silenced. Omitted on
   * the web, where every part plays through SoundFont (§3.8).
   */
  vstTransport?: VstTransport;
  /**
   * Desktop audio render mode. In `"native"` mode every part plays through the
   * native mixer (VST parts through their plugin, the rest through the built-in
   * SoundFont) sharing one clock and the VST reverb bus; the browser engine still
   * runs to drive the playhead/metronome but its audio is silenced. In `"web"`
   * (default) the native host is unused and everything plays in the browser.
   */
  audioRenderMode?: "web" | "native";
  /** Document filename used to seed repeatable slash accompaniment. */
  accompanimentSeed?: string;
  /** Host-owned built-in SoundFont source. Omit for the configured browser asset URL. */
  soundfontLoader?: SoundfontLoader;
  /** Called after the built-in SoundFont is loaded and validated. */
  onSoundfontLoaded?: (buffer: ArrayBuffer) => void;
  children: ReactNode;
}

function countInLeadForStart(
  enabled: boolean,
  source: ClickSessionSource | null,
  wasStopped: boolean,
  startAt: number,
): number | null {
  return enabled && source && wasStopped && startAt <= 1e-6 ? countInLeadSeconds(source) : null;
}

// eslint-disable-next-line max-lines-per-function, max-statements -- audio-engine provider shell: declares ~30 refs/state for transport, scheduler, sampler, MIDI, mute/solo/level state, then wires effects for soundfont load, score-change reschedule, visible-parts gain, and tab-visibility throttle. Helpers are extracted (PartLevelRefs bundle, useFastLayoutCallback, schedulers); the remaining body is cohesive provider wiring that does not decompose cleanly.
export function PlaybackProvider({
  score,
  visiblePartIds,
  soundProfileRegistry,
  vstTransport,
  audioRenderMode = "web",
  accompanimentSeed,
  soundfontLoader,
  onSoundfontLoaded,
  children,
}: PlaybackProviderProps) {
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushTimelineRegenRef = useRef<(() => void) | null>(null);
  /** Latest sound-profile registry, read from callbacks/effects without re-subscribing. */
  const soundProfileRegistryRef = useRef<SoundProfileRegistry | undefined>(soundProfileRegistry);
  useEffect(() => {
    soundProfileRegistryRef.current = soundProfileRegistry;
  }, [soundProfileRegistry]);

  /** Latest native VST transport (desktop only), read from callbacks without re-subscribing. */
  const vstTransportRef = useRef<VstTransport | undefined>(vstTransport);
  useEffect(() => {
    vstTransportRef.current = vstTransport;
  }, [vstTransport]);
  /** Parts the VST host currently owns; their SF2 voices are muted (§3.8). */
  const vstOwnedPartsRef = useRef<ReadonlySet<number>>(new Set<number>());
  /** Latest audio render mode, read from callbacks without re-subscribing. */
  const audioRenderModeRef = useRef<"web" | "native">(audioRenderMode);
  useEffect(() => {
    audioRenderModeRef.current = audioRenderMode;
  }, [audioRenderMode]);
  /** Latest effective mute set from the mixer, re-applied to the host on each play. */
  const vstMutedPartsRef = useRef<ReadonlySet<number>>(new Set<number>());
  const selectionPartIdsRef = useRef<readonly string[] | null>(null);
  const partFilterSourceRef = useRef({ score, visiblePartIds });
  const nativeControlRevisionRef = useRef(0);
  const nativeControlWritesRef = useRef(new Set<Promise<void>>());
  const trackNativeControl = useCallback((write: Promise<void> | undefined, control: "mute" | "seek") => {
    if (!write) return;
    const pending = write.catch((error: unknown) => {
      console.warn(`[Audio] Native ${control} update failed:`, error);
    });
    nativeControlWritesRef.current.add(pending);
    void pending.then(() => {
      nativeControlWritesRef.current.delete(pending);
    });
  }, []);
  const nativeStopRef = useRef<Promise<void> | null>(null);
  const stopNativeHost = useCallback(() => {
    const transport = vstTransportRef.current;
    if (!transport) return;
    const previous = nativeStopRef.current;
    const pending = (async () => {
      // Earlier failures were reported below; an explicit Stop can retry.
      if (previous) await previous.catch(() => {});
      await transport.stop();
    })();
    nativeStopRef.current = pending;
    void pending.then(
      () => {
        if (nativeStopRef.current === pending) nativeStopRef.current = null;
      },
      (error: unknown) => {
        // Keep the rejected barrier so preparation cannot race an unstopped host.
        console.warn("[Audio] Native transport stop failed:", error);
      },
    );
  }, []);

  // --- Audio engine refs (persist across renders) ---
  const audioCtxRef = useRef<AudioContext | null>(null);
  const engineRef = useRef<PlaybackEngine | null>(null);
  const mixBusRef = useRef<GainNode | null>(null);
  const samplersRef = useRef<Map<number, ISampler>>(new Map());
  /** Engine routing table: part-level control facades plus independently
   *  addressable staff/voice lane samplers. */
  const routingSamplersRef = useRef<Map<number | string, ISampler>>(new Map());
  /** Per-part spatial nodes (for canvas visualization). */
  const spatialNodesRef = useRef<Map<number, SpatialNode>>(new Map());
  /** Per-part reverb send GainNodes. */
  const reverbSendsRef = useRef<Map<number, GainNode>>(new Map());
  /** Shared reverb engine. */
  const reverbEngineRef = useRef<ReverbEngine | null>(null);
  /** Master output node — EQ + limiter before ctx.destination. */
  const masterOutRef = useRef<GainNode | null>(null);
  /** Master volume retained before the Web Audio graph is initialized. */
  const masterVolumeRef = useRef(DEFAULT_VOLUME);
  /** Air EQ high-shelf filter on master bus. */
  const airEQRef = useRef<BiquadFilterNode | null>(null);
  /** Limiter/compressor on master bus. */
  const limiterRef = useRef<DynamicsCompressorNode | null>(null);
  const timelineRef = useRef<EngineMidiTimeline | null>(null);
  /** Per-part timeline contributions reused across edits. */
  const timelineCacheRef = useRef<TimelineCache>(createTimelineCache());
  const scoreTimelinePositionRef = useRef<Pick<
    ScoreMidiTimeline,
    "model" | "measureStartBeats" | "expandedMeasureToOriginal" | "playedSpans"
  > | null>(null);
  /** Tempo-model time→position inverse for the playhead, rebuilt with each
   *  timeline. Applied to the engine after every loadTimeline. */
  const playheadResolverRef = useRef<PlayheadResolver | null>(null);
  /** Pre-scheduled metronome click track (score times), rebuilt with each
   *  timeline. Applied to the engine alongside the playhead resolver. */
  const clickTrackRef = useRef<readonly ClickEvent[]>([]);
  /** Tempo/meter source for (re)building the click track without a full
   *  timeline regen (e.g. when the count-in toggles). */
  const clickSourceRef = useRef<ClickSessionSource | null>(null);
  /** Live mirror of `countInEnabled` so play()/click rebuilds read it without a
   *  store round-trip (matches how the metronome toggle drives the engine). */
  const countInEnabledRef = useRef(false);
  /** What the installed sampler graph was built for. Note edits keep it;
   *  only a change it cannot serve (instruments, parts, a new lane) rebuilds. */
  const samplerGraphKeyRef = useRef<SamplerGraphKey | null>(null);
  /** Advances only when a sampler graph becomes unusable or unwanted
   *  (routing change, stop, release, unmount). Score edits advance only
   *  stopGenerationRef, which cancels stale previews but must not discard a
   *  graph that still matches the instruments. */
  const samplerGraphEpochRef = useRef(0);
  /** Section-level SF2 synths (one synth per orchestra section for performance). */
  const sectionSynthsRef = useRef<Map<OrchestraSection, SectionEntry>>(new Map());
  /** Per-part orchestral base pan (-1 to +1) derived from spatial X position relative to listener. */
  const basePanRef = useRef<Map<number, number>>(new Map());
  /** Per-part mixer pan offset (-1 to +1) from the mixer knob. */
  const mixerPanRef = useRef<Map<number, number>>(new Map());
  /** Per-part mixer volume (0..1) from the mixer knob (mute folds in as 0). */
  const mixerVolumeRef = useRef<Map<number, number>>(new Map());
  const mixerSettingsRef = useRef(createMixerSettings());
  /** Whether each part uses stage-derived depth; stereo mode still follows stage X for pan. */
  const stageDepthEnabledRef = useRef<Map<number, boolean>>(new Map());
  /** Per-part reference distance (instrument projection). */
  const partRefDistRef = useRef<Map<number, number>>(new Map());
  /** Per-part orchestra section (for section-gain recomputation when listener moves). */
  const partSectionRef = useRef<Map<number, OrchestraSection>>(new Map());
  /** EQ color buses — 4 shared buses with different tonal curves for player differentiation. */
  const eqBusesRef = useRef<{ input: GainNode; filters: BiquadFilterNode[] }[]>([]);
  /** Current listener position for distance-based reverb scaling. */
  const listenerPosRef = useRef<SpatialPosition>({ ...DEFAULT_LISTENER_POSITION });
  const metronomeRef = useRef<Metronome | null>(null);
  useEffect(() => subscribeMetronomeSound((sound) => metronomeRef.current?.setSound(sound)), []);
  // Re-entrancy guard: prevents rapid Play clicks / Space presses from starting
  // multiple overlapping transports before the first play() finishes its async
  // preparation (AudioContext resume, sampler build, VST host prepare).
  const playStartInFlightRef = useRef(false);
  /** A seek made before the engine/timeline exists still owns the next start. */
  const pendingStartRef = useRef<PendingPlaybackStart | null>(null);
  /** A selection seek the loaded timeline cannot place yet (for example a
   *  measure the edit just inserted); the next regeneration resolves it. */
  const deferredSeekRef = useRef<ScorePosition | null>(null);
  const stopGenerationRef = useRef(0);
  /** Only explicit stops and unmount; a score publication also bumps the stop
   *  generation, but should restart a preparing Play rather than cancel it. */
  const stopRequestsRef = useRef(0);
  const scoreRevisionRef = useRef(0);
  const chordPreview = useMemo(() => createPublishedChordPreview(), []);
  const reconcileMixer = useMemo(() => createMixerIdentity(), []);
  const mixerMutesRef = useRef(new Map<number, boolean>());

  useLayoutEffect(() => {
    const mutes = mixerMutesRef.current;
    for (const index of mutes.keys()) mutes.set(index, false);
    for (const index of mixerVolumeRef.current.keys()) mutes.set(index, vstMutedPartsRef.current.has(index));
    for (const index of vstMutedPartsRef.current) mutes.set(index, true);
    const settings = mixerSettingsRef.current;
    reconcileMixer(playbackPartIds(score), [
      mixerVolumeRef.current,
      mixerPanRef.current,
      stageDepthEnabledRef.current,
      settings.nativeGains,
      settings.positions,
      settings.ensembleEnabled,
      settings.layerPans,
      mutes,
    ]);
    vstMutedPartsRef.current = new Set([...mutes].filter(([, muted]) => muted).map(([index]) => index));
    partFilterSourceRef.current = { score, visiblePartIds };
  }, [score, visiblePartIds, reconcileMixer]);

  useLayoutEffect(() => {
    const generation = stopGenerationRef;
    return () => {
      generation.current++;
      void chordPreview.cancel();
    };
  }, [chordPreview]);

  // Bundle the refs that level-recompute helpers read from. Built once
  // (all underlying ref objects are stable for the provider's lifetime),
  // so the bundle has a stable identity safe to use in `useCallback` deps.
  const levelRefs = useMemo<PartLevelRefs>(
    () => ({
      audioCtxRef,
      samplersRef,
      spatialNodesRef,
      sectionSynthsRef,
      listenerPosRef,
      partRefDistRef,
      partSectionRef,
      basePanRef,
      mixerPanRef,
      mixerVolumeRef,
      stageDepthEnabledRef,
    }),
    [],
  );

  // Lazy-init AudioContext + engine on first interaction
  const ensureEngine = useCallback(() => {
    if (!audioCtxRef.current || audioCtxRef.current.state === "closed") {
      audioCtxRef.current = new AudioContext({ latencyHint: "playback" });
    }

    // Master output chain: masterOut → airEQ → limiter → ctx.destination
    if (!masterOutRef.current || !masterOutRef.current.context || masterOutRef.current.context.state === "closed") {
      const ctx = audioCtxRef.current;
      const masterOut = ctx.createGain();
      masterOut.gain.value = masterVolumeRef.current;

      // Air EQ: gentle high-shelf boost to add presence/shimmer to GM instruments
      const airEQ = ctx.createBiquadFilter();
      airEQ.type = "highshelf";
      airEQ.frequency.value = AIR_EQ_FREQUENCY;
      airEQ.gain.value = mixerSettingsRef.current.airEQGain;

      // Limiter: prevent clipping, gentle glue compression
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = mixerSettingsRef.current.limiterThreshold;
      limiter.ratio.value = mixerSettingsRef.current.limiterRatio;
      limiter.knee.value = LIMITER_KNEE_DB;
      limiter.attack.value = LIMITER_ATTACK_SECONDS;
      limiter.release.value = LIMITER_RELEASE_SECONDS;

      masterOut.connect(airEQ);
      airEQ.connect(limiter);
      limiter.connect(ctx.destination);
      masterOutRef.current = masterOut;
      airEQRef.current = airEQ;
      limiterRef.current = limiter;
    }

    if (!mixBusRef.current || !mixBusRef.current.context || mixBusRef.current.context.state === "closed") {
      const bus = audioCtxRef.current.createGain();
      bus.gain.value = 1.0;
      bus.connect(masterOutRef.current!);
      mixBusRef.current = bus;
    }
    if (!reverbEngineRef.current) {
      const reverb = new ReverbEngine(audioCtxRef.current, masterOutRef.current!);
      reverbEngineRef.current = reverb;
      // Eagerly load the saved reverb preset (Musikverein by default). Reverb is
      // supplemental, so playback must not wait for this network resource.
      void (async () => {
        const preset = REVERB_PRESETS.find((p: ReverbPreset) => p.id === mixerSettingsRef.current.reverbPreset);
        if (preset) await reverb.loadPreset(preset);
      })().catch((err: unknown) => {
        console.warn("[Audio] Reverb preset failed to load; continuing dry:", err);
      });
      // loadPreset synchronously sets its default wet level before fetching.
      const wet = mixerSettingsRef.current.reverbWet;
      if (wet !== undefined) reverb.setWetLevel(wet);
    }
    if (!metronomeRef.current) {
      metronomeRef.current = new Metronome({
        audioContext: audioCtxRef.current,
        destination: masterOutRef.current!,
        sound: getMetronomeSound(),
      });
      metronomeRef.current.setVolume(mixerSettingsRef.current.metronomeVolume);
      metronomeRef.current.setEnabled(getPlaybackSnapshot().state.metronomeEnabled);
    }
    if (!engineRef.current || !engineRef.current.getTimeline) {
      engineRef.current = new PlaybackEngine(audioCtxRef.current);

      // Pre-scheduled metronome: clicks ride the engine's look-ahead window so
      // they land sample-accurately on the audio clock. Metronome.scheduleClick
      // no-ops while disabled, so toggling the metronome on/off mid-playback
      // takes effect within one schedule window without rebuilding anything.
      engineRef.current.setClickCallback((audioTime, level) => metronomeRef.current?.scheduleClick(audioTime, level));

      // Forward playhead events to React state.
      engineRef.current.on("playhead", (detail) => {
        dispatchPlayback({ type: "SET_PLAYHEAD", position: detail.position });
      });
      engineRef.current.on("state", (detail) => {
        // Natural completion must stop the native clock too. A paused timeline
        // reload must not interrupt the commit audition that followed Pause.
        if (detail.previousState === "playing" && detail.state === "stopped") stopNativeHost();
        dispatchPlayback({ type: "SET_STATUS", status: detail.state as PlaybackState["status"] });
      });
      engineRef.current.on("error", (detail) => {
        toast.error("Playback error", { description: detail.message });
      });
    }
    return engineRef.current;
  }, [stopNativeHost]);

  /** Dispose all current samplers, section SF2 synths, and clear the maps. */
  const disposeAllSamplers = useCallback(() => {
    for (const [, sampler] of samplersRef.current) {
      if ("dispose" in sampler && typeof sampler.dispose === "function") {
        (sampler as { dispose(): void }).dispose();
      }
    }
    samplersRef.current.clear();
    routingSamplersRef.current.clear();
    basePanRef.current.clear();
    // NOTE: mixerPanRef / mixerVolumeRef are intentionally NOT cleared here.
    // They hold the user's mixer intent (volume/pan/mute), which is independent
    // of the samplers and must survive a rebuild so the next play() re-applies
    // the current mute/solo state via the initial applyPartLevel pass.
    partRefDistRef.current.clear();
    partSectionRef.current.clear();
    // Destroy section-level SF2 synth instances
    for (const [, entry] of sectionSynthsRef.current) {
      for (const synth of entry.synths) synth.destroy();
      try {
        entry.gainNode.disconnect();
      } catch {
        /* ok */
      }
      if (entry.reverbSend)
        try {
          entry.reverbSend.disconnect();
        } catch {
          /* ok */
        }
      if (entry.predelay)
        try {
          entry.predelay.disconnect();
        } catch {
          /* ok */
        }
    }
    sectionSynthsRef.current.clear();
    samplerGraphKeyRef.current = null;
    // Disconnect EQ color buses
    for (const bus of eqBusesRef.current) {
      for (const f of bus.filters)
        try {
          f.disconnect();
        } catch {
          /* ok */
        }
      try {
        bus.input.disconnect();
      } catch {
        /* ok */
      }
    }
    eqBusesRef.current = [];
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    const samplerGraphEpoch = samplerGraphEpochRef;
    return () => {
      stopRequestsRef.current += 1;
      engineRef.current?.dispose();
      void vstTransportRef.current?.release();
      samplerGraphEpoch.current++;
      disposeAllSamplers();
      metronomeRef.current?.dispose();
      if (audioCtxRef.current?.state !== "closed") {
        void audioCtxRef.current?.close();
      }
    };
  }, [disposeAllSamplers]);

  // Both playback and note previews reuse one buffer (no AudioContext needed to load it).
  const { sf2BufferRef, sf2FetchPromiseRef } = useSoundfontBuffer(soundfontLoader, onSoundfontLoaded);
  const previewPercussion = usePercussionPreview({
    ensureEngine,
    audioContextRef: audioCtxRef,
    masterOutputRef: masterOutRef,
    sf2BufferRef,
    sf2FetchPromiseRef,
  });
  const {
    noteOn: previewInstrumentNoteOn,
    noteOff: previewInstrumentNoteOff,
    allNotesOff: previewInstrumentAllNotesOff,
  } = useMelodicPreview({ sf2BufferRef, sf2FetchPromiseRef });
  const previewPartNoteOn = useCallback(
    (midiNote: number, partIndex: number, velocity = 80, position?: PlaybackPreviewPosition): Promise<void> => {
      const part = score?.parts[partIndex];
      if (!part || !score) return previewInstrumentNoteOn(midiNote, 0, velocity);
      const resolved = resolvePreviewSound(score, partIndex, position, soundProfileRegistryRef.current);
      const program = resolved ? requireSf2Sound(part.name, resolved.sf2).primary.program : 0;
      return previewInstrumentNoteOn(midiNote, program, velocity);
    },
    [previewInstrumentNoteOn, score],
  );

  useEffect(() => {
    // Pre-fetch the AudioWorklet processor script (cached by browser)
    const baseUrl2 = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? "/";
    fetch(`${baseUrl2}sounds/spessasynth_processor.min.js`).catch(() => {});

    // Pre-import spessasynth_lib module (dynamic import, cached by bundler)
    import("spessasynth_lib").catch(() => {});
  }, []);

  /** Create samplers for all parts using SF2 section-pooled synths. */
  const buildSamplersForScore = useCallback(
    async (
      scoreParts: Score["parts"],
      ctx: AudioContext,
      _bus: GainNode,
      timeline: EngineMidiTimeline | null,
    ): Promise<{
      samplers: Map<number, ISampler>;
      routingSamplers: Map<number | string, ISampler>;
      patches: PartPatchInfo[];
    }> => {
      const samplers = new Map<number, ISampler>();
      const routingSamplers = new Map<number | string, ISampler>();
      const patches: PartPatchInfo[] = [];
      const resolvedParts = score
        ? resolveScorePlaybackParts(score, soundProfileRegistryRef.current)
        : resolvePartSounds(scoreParts, undefined, soundProfileRegistryRef.current);
      const lanes = laneIdsByPart(timeline, resolvedParts.length);
      if (score && getChordPlaybackPart(score)) lanes.set(scoreParts.length, [CHORDS_PART_ID]);

      // Wait for SF2 buffer
      let sf2Buffer = sf2BufferRef.current;
      if (!sf2Buffer && sf2FetchPromiseRef.current) {
        sf2Buffer = await sf2FetchPromiseRef.current;
      }

      // Clear old spatial nodes and reverb sends
      for (const [, node] of spatialNodesRef.current) node.disconnect();
      spatialNodesRef.current.clear();
      reverbSendsRef.current.clear();

      // Resolve each part through the built-in compatibility profile before
      // constructing any SF2 source or section routing.
      // Group parts by orchestra section for SF2 synth sharing
      const sectionParts = groupPartsBySection(
        resolvedParts.map((part) => ({
          ...part,
          position: mixerSettingsRef.current.positions.get(part.index) ?? part.position,
        })),
      );

      // ── EQ color buses ─────────────────────────────────────────────
      // 4 shared buses with slightly different EQ curves so that sections
      // routed through different buses get subtly distinct tonal colors.
      // Sections are assigned round-robin (modulo 4). See buildEqColorBuses
      // for the per-bus parameter values.
      const masterOut = masterOutRef.current!;
      const eqBuses = buildEqColorBuses(ctx, masterOut, eqBusesRef.current);
      eqBusesRef.current = eqBuses;

      // Build one SF2 synth per section (gain-based distance, reverb send,
      // pre-delay, EQ color bus). See buildSectionSynths for the per-section
      // routing details.
      const USABLE_CHANNELS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15];
      if (sf2Buffer) {
        const sectionMap = await buildSectionSynths({
          ctx,
          sf2Buffer,
          sectionParts,
          eqBuses,
          reverb: reverbEngineRef.current,
          listenerPos: listenerPosRef.current,
        });
        for (const [section, entry] of sectionMap) {
          sectionSynthsRef.current.set(section, entry);
        }
      }

      // Decide which GS drum kit (program on bank 128) the percussion section
      // should load. See selectDrumKitProgram for the heuristic.
      const drumKitProgram = selectDrumKitProgram(scoreParts);

      // Create per-part samplers using section synths. See createPartSampler
      // for the per-part routing/classification details.
      const partRefs = {
        samplers,
        spatialNodes: spatialNodesRef.current,
        sectionSynths: sectionSynthsRef.current,
        partSection: partSectionRef.current,
        partRefDist: partRefDistRef.current,
        basePan: basePanRef.current,
        mixerVolume: mixerVolumeRef.current,
      };
      for (let i = 0; i < resolvedParts.length; i++) {
        await createPartSampler({
          partIndex: i,
          resolved: resolvedParts[i]!,
          ctx,
          masterOut,
          sf2Buffer: sf2Buffer ?? null,
          drumKitProgram,
          usableChannels: USABLE_CHANNELS,
          reverb: reverbEngineRef.current,
          refs: partRefs,
          laneIds: lanes.get(i)!,
          routingSamplers,
          patches,
        });
      }
      setSpatialListener(ctx, listenerPosRef.current.x, listenerPosRef.current.y);

      // Stash the freshly-built samplers so applyPartLevel can find them when
      // we run the initial proximity / pan-compensation pass below. (The
      // outer caller also assigns samplersRef, but the section/level
      // recompute needs it now.)
      for (const [i, s] of samplers) {
        samplersRef.current.set(i, s);
        applySamplerSettings(i, s, spatialNodesRef.current.get(i), mixerSettingsRef.current);
      }
      // Initialize section gains and per-part CC7/CC10 from the saved
      // listener and mixer state before any notes are scheduled.
      for (const section of sectionSynthsRef.current.keys()) {
        recomputeSectionGain(section, levelRefs);
      }
      for (const i of samplers.keys()) {
        applyPartLevel(i, levelRefs);
      }

      // Apply per-part micro-detuning so unisons (e.g. 4 horns on the same
      // note) sound like distinct players rather than producing phase
      // artefacts. See applyDetuneSpread for the spread math.
      applyDetuneSpread(resolvedParts, samplers);

      // Warm up every section synth before returning. See warmUpSectionSynths
      // for the why; without this, the first noteOn after page load can race
      // the AudioWorklet's message processing.
      await warmUpSectionSynths(sectionSynthsRef.current.values());

      return { samplers, routingSamplers, patches };
    },
    [levelRefs, score, sf2BufferRef, sf2FetchPromiseRef],
  );

  const samplerBuildRef = useRef<{
    key: SamplerGraphKey | null;
    epoch: number;
    promise: ReturnType<typeof buildSamplersForScore>;
  } | null>(null);
  const createSamplersForScore = useCallback(
    (...args: Parameters<typeof buildSamplersForScore>): ReturnType<typeof buildSamplersForScore> => {
      const key = score ? samplerGraphKey(score, args[3]) : null;
      const epoch = samplerGraphEpochRef.current;
      const previous = samplerBuildRef.current;
      // Consumers discard a graph only when its epoch was invalidated. Share
      // within an epoch; newer builds wait for that cleanup before starting.
      const shared = key ? samplerGraphServes(previous?.key ?? null, key) : previous?.key === null;
      if (previous && shared && previous.epoch === epoch) return previous.promise;
      const promise = (async () => {
        await previous?.promise.catch(() => {});
        disposeAllSamplers();
        return buildSamplersForScore(...args);
      })().finally(() => {
        if (samplerBuildRef.current?.promise === promise) samplerBuildRef.current = null;
      });
      samplerBuildRef.current = { key, epoch, promise };
      return promise;
    },
    [score, buildSamplersForScore, disposeAllSamplers],
  );

  // --- Actions (play defined later, after createSamplersForScore) ---

  // Eligibility gates events without changing the mixer or its saved gains.
  const applyViewPartFilter = useCallback(() => {
    const engine = engineRef.current;
    const { score, visiblePartIds } = partFilterSourceRef.current;
    if (!engine || !score) return;
    engine.setViewPartFilter(
      computeViewPartFilter({
        parts: score.parts,
        visiblePartIds,
        selectionPartIds: selectionPartIdsRef.current,
        vstOwnedParts: vstOwnedPartsRef.current,
        chordPartIndex: getChordPlaybackPart(score)?.partIndex,
      }),
    );
  }, []);

  const nativeMutedParts = useCallback(() => {
    const { score, visiblePartIds } = partFilterSourceRef.current;
    const muted = new Set(vstMutedPartsRef.current);
    if (!score) return muted;
    const allowed = computeViewPartFilter({
      parts: score.parts,
      visiblePartIds,
      selectionPartIds: selectionPartIdsRef.current,
      vstOwnedParts: new Set(),
      chordPartIndex: getChordPlaybackPart(score)?.partIndex,
    });
    if (allowed) {
      for (let index = 0; index < playbackPartIds(score).length; index++) {
        if (!allowed.has(index)) muted.add(index);
      }
    }
    const chordIndex = getChordPlaybackPart(score)?.partIndex;
    if (chordPreview.isActive() && chordIndex !== undefined && !vstMutedPartsRef.current.has(chordIndex)) {
      muted.delete(chordIndex);
    }
    return muted;
  }, [chordPreview]);

  const syncLiveNativeMute = useCallback(() => {
    trackNativeControl(vstTransportRef.current?.setMutedParts(nativeMutedParts()), "mute");
  }, [nativeMutedParts, trackNativeControl]);

  const setSelectionPartIds = useCallback(
    (partIds: readonly string[] | null) => {
      selectionPartIdsRef.current = partIds === null ? null : [...partIds];
      nativeControlRevisionRef.current++;
      applyViewPartFilter();
      syncLiveNativeMute();
    },
    [applyViewPartFilter, syncLiveNativeMute],
  );

  const setSelectionStaffCount = useCallback((staffCount: number | null) => {
    dispatchPlayback({ type: "SET_SELECTION_STAFF_COUNT", staffCount });
  }, []);

  // Prepare the native host for a play and silence the browser voices it owns.
  // In web mode (default) the host is skipped so every part plays in the browser;
  // in native mode all VST and pitched SF2 parts are hosted while the browser
  // engine keeps driving the playhead/metronome. On the web no transport is
  // injected, so every part stays on SoundFont (§3.8).
  const prepareNativeHost = useCallback(
    async (chordAudition = false) => {
      const vstTransport = vstTransportRef.current;
      const nativeMode = audioRenderModeRef.current === "native";
      if (vstTransport && score && nativeMode) {
        while (nativeStopRef.current) await nativeStopRef.current;
        const resolved = resolveScorePlaybackParts(score, soundProfileRegistryRef.current);
        if (resolved.some((part) => part.instruments)) {
          toast.info("Instrument changes use browser SoundFont playback", {
            description:
              "Native and VST transport cannot switch sound profiles within a part. Changed parts use their SoundFont fallback.",
          });
        }
        const plan: VstPreparePlan = {
          accompanimentSeed,
          vstParts: collectVstAssignments(resolved),
          sf2Parts: collectSf2Assignments(resolved),
        };
        const syncMixer = async () => {
          let revision: number;
          do {
            // An older mute or selection seek can otherwise land after the
            // awaited mixer snapshot and cut off its first preview note.
            while (nativeControlWritesRef.current.size) await Promise.all(nativeControlWritesRef.current);
            revision = nativeControlRevisionRef.current;
            const mutedParts = nativeMutedParts();
            const chordIndex = getChordPlaybackPart(score)?.partIndex;
            if (chordAudition && chordIndex !== undefined && !vstMutedPartsRef.current.has(chordIndex)) {
              mutedParts.delete(chordIndex);
            }
            await applyNativeMixer(vstTransport, playbackPartIds(score).length, {
              gains: mixerSettingsRef.current.nativeGains,
              pans: mixerPanRef.current,
              mutedParts,
            });
            // A write can finish after newer live edits. Reapply and await the
            // latest intent before the first note, not a captured mute snapshot.
          } while (revision !== nativeControlRevisionRef.current);
        };
        await syncMixer();
        vstOwnedPartsRef.current = await prepareVstOwnedParts(vstTransport, score, plan);
        applyViewPartFilter();
        // Read again after asynchronous loading: mixer edits during preparation win.
        await syncMixer();
      } else if (vstOwnedPartsRef.current.size > 0) {
        // Left native mode (or nothing to host): un-silence every browser voice.
        vstOwnedPartsRef.current = new Set<number>();
        applyViewPartFilter();
      }
    },
    [score, accompanimentSeed, applyViewPartFilter, nativeMutedParts],
  );

  const pause = useCallback(() => {
    void chordPreview.cancel();
    engineRef.current?.pause();
    stopNativeHost();
    dispatchPlayback({ type: "PAUSE" });
  }, [chordPreview, stopNativeHost]);

  const stop = useCallback(() => {
    void chordPreview.cancel();
    stopGenerationRef.current++;
    // A graph still loading for a stopped preview is released rather than
    // installed; an installed graph stays warm below.
    samplerGraphEpochRef.current++;
    stopRequestsRef.current += 1;
    pendingStartRef.current = null;
    deferredSeekRef.current = null;
    // Playing -> stopped is synchronized by the engine state callback.
    if (engineRef.current?.getState() !== "playing") stopNativeHost();
    engineRef.current?.stop();
    // Keep the valid graph warm; stopping already cancels queued notes and
    // silences voices. Routing changes and unmount own sampler disposal.
    for (const sampler of samplersRef.current.values()) {
      sampler.resetTechniqueState?.();
      sampler.sendControl?.(64, 0);
      sampler.sendControl?.(66, 0);
    }
    dispatchPlayback({ type: "STOP" });
  }, [chordPreview, stopNativeHost]);

  const releaseAudio = useCallback(async () => {
    stop();
    disposeAllSamplers();
    vstOwnedPartsRef.current = new Set<number>();
    const transport = vstTransportRef.current;
    const ctx = audioCtxRef.current;
    await Promise.all([
      transport?.release().catch((error: unknown) => {
        console.warn("[Audio] Native host release failed:", error);
      }),
      ctx?.state === "running" ? ctx.suspend() : undefined,
    ]);
  }, [stop, disposeAllSamplers]);

  const seekTo = useCallback(
    (seconds: number, scorePosition?: ScorePosition) => {
      void chordPreview.cancel();
      deferredSeekRef.current = null;
      if (engineRef.current?.getState() !== "playing") {
        pendingStartRef.current = {
          seconds: Math.max(0, Math.min(seconds, timelineRef.current?.duration ?? Infinity)),
          scorePosition,
        };
      }
      // Publish the requested position first. PlaybackEngine emits the precise
      // measure/beat synchronously when available, and that resolved update must
      // come after—not be overwritten by—the optimistic one.
      dispatchPlayback({ type: "SEEK", seconds });
      engineRef.current?.seek(seconds);
      nativeControlRevisionRef.current++;
      trackNativeControl(vstTransportRef.current?.seek(seconds), "seek");
    },
    [chordPreview, trackNativeControl],
  );
  const seek = useCallback((seconds: number) => seekTo(seconds), [seekTo]);

  const setTempo = useCallback((bpm: number) => {
    engineRef.current?.setTempo(bpm);
    dispatchPlayback({ type: "SET_TEMPO", bpm });
  }, []);

  const setVolume = useCallback((volume: number) => {
    const clamped = applyMasterVolume(masterOutRef.current, volume);
    masterVolumeRef.current = clamped;
    dispatchPlayback({ type: "SET_VOLUME", volume: clamped });
  }, []);

  const setMetronomeVolume = useCallback((volume: number) => {
    const clamped = Math.max(0, Math.min(1, volume));
    mixerSettingsRef.current.metronomeVolume = clamped;
    metronomeRef.current?.setVolume(clamped);
  }, []);

  const toggleMetronome = useCallback(() => {
    dispatchPlayback({ type: "TOGGLE_METRONOME" });
    metronomeRef.current?.setEnabled(getPlaybackSnapshot().state.metronomeEnabled);
  }, []);

  /** Rebuild the click track from the cached tempo/meter source (honoring the
   *  count-in toggle) and push it to the engine. */
  const applyClickTrack = useCallback(() => {
    const src = clickSourceRef.current;
    if (!src) return;
    clickTrackRef.current = buildClickTrack(src, { countIn: countInEnabledRef.current });
    engineRef.current?.setClickTrack(clickTrackRef.current);
  }, []);

  const toggleCountIn = useCallback(() => {
    dispatchPlayback({ type: "TOGGLE_COUNT_IN" });
    countInEnabledRef.current = !countInEnabledRef.current;
    applyClickTrack();
  }, [applyClickTrack]);

  const setLoop = useCallback((start: number, end: number) => {
    dispatchPlayback({ type: "SET_LOOP", start, end });
  }, []);

  const clearLoop = useCallback(() => {
    dispatchPlayback({ type: "CLEAR_LOOP" });
  }, []);

  const applyMix = useCallback(
    (partIndex: number, volume: number, pan: number, muted: boolean, stageDepthEnabled: boolean) => {
      const effectiveVolume = muted ? 0 : volume;
      // Store mixer volume + pan unconditionally (even before samplers exist)
      // so the values survive across view switches and sampler rebuilds. The
      // initial applyPartLevel pass in createSamplersForScore then applies them
      // when the samplers are (re)built — which is what makes mute/solo honored
      // when playback is started from any view, not just the mixer page.
      mixerVolumeRef.current.set(partIndex, effectiveVolume);
      const currentScore = partFilterSourceRef.current.score;
      if (effectiveVolume === 0 && currentScore && partIndex === getChordPlaybackPart(currentScore)?.partIndex) {
        void chordPreview.cancel();
      }
      mixerSettingsRef.current.nativeGains.delete(partIndex);
      mixerSettingsRef.current.nativeGains.set(partIndex, volume);
      mixerPanRef.current.delete(partIndex);
      mixerPanRef.current.set(partIndex, pan);
      nativeControlRevisionRef.current++;
      stageDepthEnabledRef.current.set(partIndex, stageDepthEnabled);
      // Native faders retain their level independently of the per-part mute set;
      // muting one part must not zero the shared output of a multitimbral VST.
      if (audioRenderModeRef.current === "native") {
        void vstTransportRef.current?.setPartGain(partIndex, volume);
        void vstTransportRef.current?.setPartPan?.(partIndex, pan);
      }
      const sampler = samplersRef.current.get(partIndex);
      if (!sampler) return;
      // Combined level/pan are applied via applyPartLevel so spatial proximity
      // and pan-compensation are stacked on top of mixer state in one place.
      const section = partSectionRef.current.get(partIndex);
      if (section) applySectionLevels(section, levelRefs);
      else applyPartLevel(partIndex, levelRefs);
      void sampler;
    },
    [levelRefs, chordPreview],
  );

  const setVstMutedParts = useCallback(
    (mutedParts: ReadonlySet<number>) => {
      vstMutedPartsRef.current = new Set(mutedParts);
      const currentScore = partFilterSourceRef.current.score;
      const chordIndex = currentScore ? getChordPlaybackPart(currentScore)?.partIndex : undefined;
      if (chordIndex !== undefined && mutedParts.has(chordIndex)) void chordPreview.cancel();
      nativeControlRevisionRef.current++;
      syncLiveNativeMute();
    },
    [syncLiveNativeMute, chordPreview],
  );

  const setEnsembleLayer = useCallback((partIndex: number, enabled: boolean) => {
    mixerSettingsRef.current.ensembleEnabled.set(partIndex, enabled);
    const sampler = samplersRef.current.get(partIndex);
    if (sampler) setEnsembleLayersEnabled(sampler, enabled);
  }, []);

  const setAirEQGain = useCallback((gainDb: number) => {
    mixerSettingsRef.current.airEQGain = gainDb;
    const eq = airEQRef.current;
    if (eq) eq.gain.setValueAtTime(gainDb, eq.context.currentTime);
  }, []);

  const setLimiterThreshold = useCallback((thresholdDb: number) => {
    mixerSettingsRef.current.limiterThreshold = thresholdDb;
    const lim = limiterRef.current;
    if (lim) lim.threshold.setValueAtTime(thresholdDb, lim.context.currentTime);
  }, []);

  const setLimiterRatio = useCallback((ratio: number) => {
    mixerSettingsRef.current.limiterRatio = ratio;
    const lim = limiterRef.current;
    if (lim) lim.ratio.setValueAtTime(ratio, lim.context.currentTime);
  }, []);

  const applyLayerPan = useCallback((partIndex: number, layerIndex: number, pan: number) => {
    const pans = mixerSettingsRef.current.layerPans.get(partIndex) ?? new Map<number, number>();
    pans.set(layerIndex, pan);
    mixerSettingsRef.current.layerPans.set(partIndex, pans);
    const sampler = samplersRef.current.get(partIndex);
    if (sampler && "setLayerPan" in sampler) {
      (sampler as { setLayerPan(index: number, pan: number): void }).setLayerPan(layerIndex, pan);
    }
  }, []);

  const getAudioExportSettings = useCallback(
    (partCount: number) => audioExportSettings(mixerSettingsRef.current, listenerPosRef.current, partCount),
    [],
  );

  /**
   * Scale a part's reverb send gain based on distance from the listener.
   * Closer instruments sound drier (intimate/present); farther instruments
   * sound wetter (enveloped by the hall). Range spans ~25 dB so the
   * dry/wet contrast across the stage is musically obvious. Ramped to
   * avoid zipper noise when the listener moves.
   */
  const updateReverbSend = useCallback((partIndex: number, partX: number, partY: number) => {
    const send = reverbSendsRef.current.get(partIndex);
    if (!send) return;
    const lx = listenerPosRef.current.x;
    const ly = listenerPosRef.current.y;
    const dist = Math.sqrt((partX - lx) ** 2 + (partY - ly) ** 2);
    // Orchestral range: ~0m (right at the listener) to ~14m (back of stage)
    const MIN_SEND = 0.05;
    const MAX_SEND = 0.9;
    const MAX_DIST = 14;
    const t = Math.min(dist / MAX_DIST, 1);
    const target = MIN_SEND + t * (MAX_SEND - MIN_SEND);
    const ctx = audioCtxRef.current;
    if (ctx) {
      send.gain.setTargetAtTime(target, ctx.currentTime, 0.05);
    } else {
      send.gain.value = target;
    }
  }, []);

  const applySpatialPosition = useCallback(
    (partIndex: number, x: number, y: number) => {
      mixerSettingsRef.current.positions.set(partIndex, { x, y });
      const node = spatialNodesRef.current.get(partIndex);
      if (node) node.setPosition(x, y);
      updateReverbSend(partIndex, x, y);
      const section = partSectionRef.current.get(partIndex);
      if (section) applySectionLevels(section, levelRefs);
      else applyPartLevel(partIndex, levelRefs);
    },
    [updateReverbSend, levelRefs],
  );

  const applySpatialListener = useCallback(
    (x: number, y: number) => {
      const ctx = audioCtxRef.current;
      if (ctx) setSpatialListener(ctx, x, y);
      listenerPosRef.current = { x, y };
      // Section-level reverb sends still track the centroid (these are coarse
      // by design). The dry section gain is normalized separately against its
      // loudest current member.
      for (const [section, entry] of sectionSynthsRef.current) {
        const dist = sectionListenerDistance(entry.position, { x, y });
        if (entry.reverbSend) {
          entry.reverbSend.gain.setTargetAtTime(sectionReverbSend(dist), ctx?.currentTime ?? 0, 0.05);
        }
        if (entry.predelay) {
          entry.predelay.delayTime.setTargetAtTime(sectionPredelaySeconds(dist), ctx?.currentTime ?? 0, 0.05);
        }
        recomputeSectionGain(section, levelRefs);
      }
      // Recompute per-part reverb send + combined level/pan now that the
      // listener has moved.
      for (const [i, node] of spatialNodesRef.current) {
        const pos = node.getPosition();
        updateReverbSend(i, pos.x, pos.y);
        applyPartLevel(i, levelRefs);
      }
    },
    [updateReverbSend, levelRefs],
  );

  const setReverbPreset = useCallback(async (presetId: string) => {
    const preset = REVERB_PRESETS.find((p: ReverbPreset) => p.id === presetId);
    if (!preset) return;
    mixerSettingsRef.current.reverbPreset = presetId;
    mixerSettingsRef.current.reverbWet = undefined;
    await reverbEngineRef.current?.loadPreset(preset);
  }, []);

  const setReverbWet = useCallback((level: number) => {
    mixerSettingsRef.current.reverbWet = level;
    reverbEngineRef.current?.setWetLevel(level);
  }, []);

  // Convert an authored score position to its performed timeline position.
  const measureBeatToSeconds = useCallback((measureIndex: number, beat: number): number | null => {
    const tl = scoreTimelinePositionRef.current;
    return tl ? sourceMeasureBeatToSeconds(tl, measureIndex, beat) : null;
  }, []);

  const seekScorePosition = useCallback(
    (measureIndex: number, beat: number) => {
      const seconds = measureBeatToSeconds(measureIndex, beat);
      if (seconds !== null) seekTo(seconds, { measureIndex, beat });
      else deferredSeekRef.current = { measureIndex, beat };
    },
    [measureBeatToSeconds, seekTo],
  );

  // Native mode: preview through the same host that drives playback, so a
  // click-to-hear sounds exactly like Play (correct VST/SF2 voice + shared
  // reverb). Lazily load the host on the first click (that first click stalls);
  // once loaded, later previews are instant. Returns true when the host voiced
  // the note, false when the caller should fall back to the browser sampler.
  const tryNativePreview = useCallback(
    async (midiNote: number, partIndex: number | undefined, velocity: number, durationMs: number): Promise<boolean> => {
      if (audioRenderModeRef.current !== "native" || partIndex === undefined || !vstTransportRef.current || !score) {
        return false;
      }
      try {
        await prepareNativeHost();
        if (!vstOwnedPartsRef.current.has(partIndex)) return false;
        return await vstTransportRef.current.previewNote(partIndex, midiNote, velocity, durationMs);
      } catch (err) {
        console.warn("[Audio] Native preview failed, falling back to SF2:", err);
        return false;
      }
    },
    [score, prepareNativeHost],
  );

  const auditionChord = useCallback(
    async (chord: ChordSymbol): Promise<void> => {
      const lane = score && getChordPlaybackPart(score);
      const mode = audioRenderModeRef.current;
      const generation = stopGenerationRef.current;
      const eligible = () =>
        !!lane &&
        !playStartInFlightRef.current &&
        engineRef.current?.getState() !== "playing" &&
        stopGenerationRef.current === generation &&
        audioRenderModeRef.current === mode &&
        !vstMutedPartsRef.current.has(lane.partIndex) &&
        (mixerVolumeRef.current.get(lane.partIndex) ?? 1) > 0;
      await chordPreview.preview(
        chord,
        lane && score
          ? {
              partIndex: lane.partIndex,
              native:
                mode === "native" && vstTransportRef.current
                  ? { transport: vstTransportRef.current, prepare: () => prepareNativeHost(true) }
                  : undefined,
              browser: async (current) => {
                if (!current()) return null;
                const generation = stopGenerationRef.current;
                ensureEngine();
                const ctx = audioCtxRef.current!;
                if (ctx.state === "suspended") await ctx.resume();
                if (!current()) return null;
                const key = samplerGraphKey(score, timelineRef.current);
                if (!samplerGraphServes(samplerGraphKeyRef.current, key)) {
                  const epoch = samplerGraphEpochRef.current;
                  const result = await createSamplersForScore(
                    score.parts,
                    ctx,
                    mixBusRef.current!,
                    timelineRef.current,
                  );

                  // A superseded click relinquishes the audition, not the
                  // graph: a later preview or Play still uses it unless the
                  // routing changed or audio was released meanwhile.
                  if (epoch !== samplerGraphEpochRef.current) {
                    disposeAllSamplers();
                    return null;
                  }
                  samplersRef.current = result.samplers;
                  routingSamplersRef.current = result.routingSamplers;
                  samplerGraphKeyRef.current = key;
                  dispatchPlayback({ type: "SET_PART_PATCHES", patches: result.patches });
                  if (timelineRef.current) {
                    engineRef.current?.loadTimeline(timelineRef.current, result.routingSamplers);
                    engineRef.current?.setPlayheadResolver(playheadResolverRef.current);
                    engineRef.current?.setClickTrack(clickTrackRef.current);
                  }
                  if (generation !== stopGenerationRef.current) return null;
                }
                const sampler = samplersRef.current.get(lane.partIndex);
                return sampler ? { sampler, context: ctx } : null;
              },
            }
          : undefined,
        eligible,
      );
    },
    [score, chordPreview, prepareNativeHost, ensureEngine, disposeAllSamplers, createSamplersForScore],
  );

  useLayoutEffect(() => {
    chordPreview.publish({ score, mode: audioRenderMode, transport: vstTransport, audition: auditionChord }, () => {
      stopGenerationRef.current++;
    });
  }, [score, audioRenderMode, vstTransport, chordPreview, auditionChord]);

  const previewChord = useCallback(
    (chord: ChordSymbol, updatedScore?: Score) => chordPreview.request(chord, updatedScore),
    [chordPreview],
  );

  // Note preview using active samplers — auto-initializes on first call
  const previewInitializingRef = useRef(false);
  const previewNote = useCallback(
    async (
      midiNote: number,
      partIndex?: number,
      velocity = 80,
      durationMs = 400,
      altKitProgram?: number,
      position?: PlaybackPreviewPosition,
    ) => {
      const generation = stopGenerationRef.current;
      if (await tryNativePreview(midiNote, partIndex, velocity, durationMs)) return;
      if (generation !== stopGenerationRef.current) return;

      // If samplers exist, play immediately
      let sampler = previewSampler(
        score,
        partIndex,
        position,
        samplersRef.current,
        routingSamplersRef.current,
        timelineRef.current,
      );

      if (!sampler && !previewInitializingRef.current && score && timelineRef.current) {
        // Auto-initialize audio engine + samplers on first preview attempt
        previewInitializingRef.current = true;
        try {
          const engine = ensureEngine();
          const ctx = audioCtxRef.current;
          if (ctx) {
            if (ctx.state === "suspended") await ctx.resume();
            const epoch = samplerGraphEpochRef.current;
            const result = await createSamplersForScore(score.parts, ctx, mixBusRef.current!, timelineRef.current);
            // An edit published during the build only cancels this preview;
            // the graph still matches the instruments and is kept.
            if (epoch !== samplerGraphEpochRef.current) {
              disposeAllSamplers();
              return;
            }
            samplersRef.current = result.samplers;
            routingSamplersRef.current = result.routingSamplers;
            samplerGraphKeyRef.current = samplerGraphKey(score, timelineRef.current);
            dispatchPlayback({ type: "SET_PART_PATCHES", patches: result.patches });
            // A score edit can already have loaded this timeline with empty
            // routing while the cancelled build was pending.
            engine.loadTimeline(timelineRef.current, result.routingSamplers);
            engine.setPlayheadResolver(playheadResolverRef.current);
            engine.setClickTrack(clickTrackRef.current);
            if (generation !== stopGenerationRef.current) return;
            // Now try again
            sampler = previewSampler(
              score,
              partIndex,
              position,
              samplersRef.current,
              routingSamplersRef.current,
              timelineRef.current,
            );
          }
        } catch (err) {
          console.warn("[Audio] Preview init failed:", err);
        } finally {
          previewInitializingRef.current = false;
        }
      }

      if (sampler) {
        // The AudioContext may have suspended while the user wasn't interacting
        // (browser autoplay policy / tab-switching). Resume it so noteOn isn't
        // silently swallowed by the audio worklet.
        const ctx = audioCtxRef.current;
        if (ctx && ctx.state === "suspended") {
          try {
            await ctx.resume();
          } catch {
            /* ignore */
          }
          if (generation !== stopGenerationRef.current) return;
        }
        if (ctx) {
          const now = ctx.currentTime;
          sampler.noteOn(midiNote, velocity, now, altKitProgram);
          sampler.noteOff(midiNote, now + durationMs / 1000, altKitProgram);
        } else {
          sampler.noteOn(midiNote, velocity, undefined, altKitProgram);
          setTimeout(() => sampler!.noteOff(midiNote, undefined, altKitProgram), durationMs);
        }
      }
    },
    [score, ensureEngine, createSamplersForScore, disposeAllSamplers, tryNativePreview],
  );

  // --- play() defined here (after createSamplersForScore) ---
  /** Build samplers when none exist (or were cleared); false after reporting a failure. */
  const buildPlaybackGraph = useCallback(
    async (engine: ReturnType<typeof ensureEngine>, ctx: AudioContext): Promise<boolean> => {
      if (samplersRef.current.size > 0 || !score || !timelineRef.current) return true;
      // Show loading state while building samplers
      dispatchPlayback({ type: "SET_STATUS", status: "loading" });

      try {
        const { samplers, routingSamplers, patches } = await createSamplersForScore(
          score.parts,
          ctx,
          mixBusRef.current!,
          timelineRef.current,
        );
        samplersRef.current = samplers;
        routingSamplersRef.current = routingSamplers;
        samplerGraphKeyRef.current = samplerGraphKey(score, timelineRef.current);
        engine.loadTimeline(timelineRef.current, routingSamplers);
        engine.setPlayheadResolver(playheadResolverRef.current);
        engine.setClickTrack(clickTrackRef.current);
        dispatchPlayback({ type: "SET_PART_PATCHES", patches });

        // createSamplersForScore already ran an initial applyPartLevel pass
        // for every part, which applies the current mixer volume/mute stored
        // in mixerVolumeRef (see applyMix). We must NOT clobber that with a
        // flat 0.9 here, or mute/solo set from any non-mixer view would be
        // silently reset on the sampler rebuild that play() performs.
        return true;
      } catch (err) {
        console.error("Failed to build samplers:", err);
        toast.error("Audio engine failed to start", {
          description: err instanceof Error ? err.message : String(err),
        });
        dispatchPlayback({ type: "STOP" });
        return false;
      }
    },
    [score, createSamplersForScore],
  );

  const playRef = useRef<(fromSeconds?: number) => Promise<void>>(async () => {});
  const beginPlayStart = useCallback(
    () => ({ stopRequests: stopRequestsRef.current, scoreRevision: scoreRevisionRef.current, failed: false }),
    [],
  );
  /** An edit published while Play prepared superseded that start without a
   *  Stop. Begin again from the latest score once the edit is on screen. */
  const finishPlayStart = useCallback((start: ReturnType<typeof beginPlayStart>, fromSeconds?: number) => {
    const superseded =
      !start.failed &&
      stopRequestsRef.current === start.stopRequests &&
      scoreRevisionRef.current !== start.scoreRevision;
    if (!superseded) {
      playStartInFlightRef.current = false;
      return;
    }
    whenEditsPresented(() => {
      playStartInFlightRef.current = false;
      if (stopRequestsRef.current === start.stopRequests) void playRef.current(fromSeconds);
    });
  }, []);

  const play = useCallback(
    async (fromSeconds?: number) => {
      // Re-entrancy guard: ignore overlapping start requests (rapid Play clicks
      // or Space presses) while a previous play() is still preparing, or while
      // the transport is already playing. A resume from pause (getState() ===
      // "paused") and an explicit repositioned restart (fromSeconds provided)
      // are still allowed through.
      if (playStartInFlightRef.current) return;
      if (fromSeconds === undefined && engineRef.current?.getState() === "playing") return;
      playStartInFlightRef.current = true;
      const start = beginPlayStart();
      try {
        const stopGeneration = stopGenerationRef.current;
        if (!(await chordPreview.cancel()) || stopGenerationRef.current !== stopGeneration) return;
        flushTimelineRegenRef.current?.();
        requirePlayableTimeline(timelineRef.current);
        const engine = ensureEngine();
        // Capture before loadTimeline can reset a paused transport during a
        // sampler rebuild. Both native and browser engines use this origin.
        const pendingStart = pendingStartRef.current;
        const resumeAt = engine.getScoreTimeSeconds();
        const wasStopped = engine.getState() === "stopped";
        const ctx = audioCtxRef.current!;

        // Resume AudioContext (browser requires user gesture)
        if (ctx.state === "suspended") {
          await ctx.resume();
        }
        if (stopGenerationRef.current !== stopGeneration) return;

        if (!(await buildPlaybackGraph(engine, ctx))) {
          start.failed = true;
          return;
        }

        // Ensure timeline is loaded into the engine (may have been skipped if
        // samplers were pre-built by previewNote auto-init)
        if (timelineRef.current && !engine.getTimeline()) {
          engine.loadTimeline(timelineRef.current, routingSamplersRef.current);
          engine.setPlayheadResolver(playheadResolverRef.current);
          engine.setClickTrack(clickTrackRef.current);
        }

        // Prepare the native host (native mode) or clear ownership (web mode),
        // then start both players from the same origin.
        const vstTransport = vstTransportRef.current;
        await prepareNativeHost();
        if (stopGenerationRef.current !== stopGeneration || scoreRevisionRef.current !== start.scoreRevision) return;
        applyViewPartFilter();
        // A newer seek accepted during preparation wins; otherwise preserve
        // explicit-start precedence and the exact pre-rebuild resume position.
        const startAt = resolveTransportStart(fromSeconds, resumeAt, pendingStart, pendingStartRef.current);

        // Count-in: when enabled and starting fresh from the top (not resuming a
        // pause), begin the transport before score time 0 so the prepended
        // (negative-time) count-in clicks play into the downbeat.
        const lead = countInLeadForStart(countInEnabledRef.current, clickSourceRef.current, wasStopped, startAt);
        engine.play(lead === null ? startAt : -lead);
        pendingStartRef.current = null;
        if (vstTransport && vstOwnedPartsRef.current.size > 0) {
          void vstTransport.start(lead === null ? startAt : engine.getScoreTimeSeconds());
        }
      } catch (err) {
        start.failed = true;
        console.error("Failed to start playback:", err);
        toast.error("Audio engine failed to start", {
          description: err instanceof Error ? err.message : String(err),
        });
        dispatchPlayback({ type: "STOP" });
      } finally {
        finishPlayStart(start, fromSeconds);
      }
    },
    [
      ensureEngine,
      buildPlaybackGraph,
      prepareNativeHost,
      applyViewPartFilter,
      chordPreview,
      beginPlayStart,
      finishPlayStart,
    ],
  );
  useLayoutEffect(() => {
    playRef.current = play;
  }, [play]);

  // --- Score change → regenerate timeline only ---
  // Samplers are created lazily in play() to ensure AudioContext is from user gesture.
  // Regeneration walks the whole score, so it waits for idle time after the
  // debounce instead of landing on the next keystroke; play() flushes it, and an
  // edit during playback regenerates right after the edit's frame is presented.
  useEffect(() => {
    scoreRevisionRef.current += 1;
    if (!score) return;

    if (debounceRef.current !== null) {
      clearTimeout(debounceRef.current);
    }

    let idleHandle: number | null = null;
    let cancelPresentationWait = () => {};
    const timelineWork = trackDeferredWork("playback-timeline");
    const regenerate = () => {
      cancelPresentationWait();
      flushTimelineRegenRef.current = null;
      if (debounceRef.current !== null) clearTimeout(debounceRef.current);
      debounceRef.current = null;
      if (idleHandle !== null) cancelIdleCallback(idleHandle);
      idleHandle = null;
      const previousTimeline = scoreTimelinePositionRef.current;
      try {
        const { midiTimeline, timeline } = createScorePlaybackTimeline(
          score,
          soundProfileRegistryRef.current,
          (diagnostic) => {
            if (diagnostic.code === "glissando-playback-unsupported") {
              toast.warning("Glissando playback unavailable", {
                description: diagnostic.message,
                id: "glissando-playback",
              });
            }
          },
          timelineCacheRef.current,
          accompanimentSeed,
        );
        // Edits outside the playback inputs (mixer, layout, text) reuse the
        // previous timeline object; its derived state is already installed.
        const reused = midiTimeline === scoreTimelinePositionRef.current && timeline === timelineRef.current;
        timelineRef.current = timeline;
        scoreTimelinePositionRef.current = midiTimeline;

        if (!reused) {
          playheadResolverRef.current = createPlayheadResolver(midiTimeline);
          engineRef.current?.setPlayheadResolver(playheadResolverRef.current);

          // Pre-schedule the metronome click track from the same tempo model.
          // Cache the tempo/meter source so the count-in can rebuild it without a
          // full timeline regen.
          clickSourceRef.current = {
            model: midiTimeline.model,
            duration: midiTimeline.duration,
            measureStartBeats: midiTimeline.measureStartBeats,
            measureTimeSignatures: midiTimeline.measureTimeSignatures,
            playedSpans: midiTimeline.playedSpans,
            expandedMeasureToOriginal: midiTimeline.expandedMeasureToOriginal,
            fermataHolds: midiTimeline.fermataHolds,
            globalMeasures: score.global.measures,
          };
          applyClickTrack();

          dispatchPlayback({ type: "SET_DURATION", duration: timeline.duration });
          if (timeline.tempoMap.length > 0) {
            dispatchPlayback({ type: "SET_SCORE_TEMPO", tempo: timeline.tempoMap[0]!.bpm });
          }
        }

        // Only dispose samplers when the installed graph cannot play this
        // timeline (instrument or part changes, or a new lane). Note edits,
        // including deleting a lane's last note, reuse the existing SF2 synths.
        const required = samplerGraphKey(score, timeline);
        const installedKey = samplerGraphKeyRef.current;
        const routingChanged = !samplerGraphServes(installedKey, required);
        const build = samplerBuildRef.current;
        const buildingCurrentGraph =
          !!build && samplerGraphServes(build.key, required) && build.epoch === samplerGraphEpochRef.current;
        // A cold commit audition can still be warming the graph for this very
        // publication. Its completion will install the refreshed timeline.
        if (routingChanged && !buildingCurrentGraph) {
          samplerGraphEpochRef.current++;
          disposeAllSamplers();
          samplerGraphKeyRef.current = null;
        }
        // The engine already holds this timeline; reload only to drop samplers
        // that were installed with it and have just been disposed.
        if (reused && (!routingChanged || installedKey === null)) return;
        const engine = engineRef.current;
        pendingStartRef.current = pendingStartAfterRegeneration(
          pendingStartRef.current,
          engine && engine.getState() !== "stopped" ? engine.getScoreTimeSeconds() : null,
          previousTimeline,
          deferredSeekRef.current,
        );
        deferredSeekRef.current = null;
        engine?.loadTimeline(timeline, routingChanged ? new Map() : routingSamplersRef.current);
        // A seek or resume point captured against the previous timeline (for
        // example the cursor advance in the edit's own task) follows its note.
        const movedTo = reresolvePendingStart(pendingStartRef.current, midiTimeline, timeline.duration);
        if (movedTo !== null) {
          dispatchPlayback({ type: "SEEK", seconds: movedTo });
          engine?.seek(movedTo);
        }
      } catch (err) {
        console.warn("Failed to generate playback timeline:", err);
        stopGenerationRef.current++;
        pendingStartRef.current = null;
        timelineRef.current = null;
        scoreTimelinePositionRef.current = null;
        engineRef.current?.stop();
        dispatchPlayback({ type: "SET_DURATION", duration: 0 });
        toast.error("Playback unavailable", { description: err instanceof Error ? err.message : String(err) });
        dispatchPlayback({ type: "STOP" });
      }
    };
    const runRegeneration = () => timelineWork.run(regenerate);
    flushTimelineRegenRef.current = runRegeneration;

    // The running transport is sounding the previous score, so replace it as
    // soon as the edit's ink is on screen rather than after debounce and idle.
    if (engineRef.current?.getState() === "playing") {
      cancelPresentationWait = whenEditsPresented(runRegeneration);
      return () => {
        timelineWork.cancel();
        cancelPresentationWait();
        if (flushTimelineRegenRef.current === runRegeneration) flushTimelineRegenRef.current = null;
      };
    }

    cancelPresentationWait = whenEditsPresented(() => {
      debounceRef.current = setTimeout(() => {
        debounceRef.current = null;
        cancelPresentationWait = whenEditsPresented(() => {
          if (typeof requestIdleCallback === "function") {
            idleHandle = requestIdleCallback(
              () => {
                idleHandle = null;
                cancelPresentationWait = whenEditsPresented(runRegeneration);
              },
              { timeout: TIMELINE_REGEN_IDLE_TIMEOUT_MS },
            );
          } else {
            runRegeneration();
          }
        });
      }, SCORE_CHANGE_DEBOUNCE_MS);
    });

    return () => {
      timelineWork.cancel();
      cancelPresentationWait();
      if (debounceRef.current !== null) {
        clearTimeout(debounceRef.current);
      }
      if (idleHandle !== null) cancelIdleCallback(idleHandle);
      if (flushTimelineRegenRef.current === runRegeneration) flushTimelineRegenRef.current = null;
    };
  }, [score, accompanimentSeed, disposeAllSamplers, applyClickTrack]);

  // --- Sync view-based part filter to the engine ---
  useEffect(() => {
    partFilterSourceRef.current = { score, visiblePartIds };
    nativeControlRevisionRef.current++;
    applyViewPartFilter();
    syncLiveNativeMute();
  }, [score, visiblePartIds, applyViewPartFilter, syncLiveNativeMute]);

  // --- Memoized context values ---

  const actionsValue = useMemo<PlaybackActions>(
    () => ({
      play,
      pause,
      stop,
      releaseAudio,
      seek,
      seekScorePosition,
      setSelectionPartIds,
      setSelectionStaffCount,
      setTempo,
      setVolume,
      setMetronomeVolume,
      toggleMetronome,
      toggleCountIn,
      setLoop,
      clearLoop,
      applyMix,
      setVstMutedParts,
      applySpatialPosition,
      applySpatialListener,
      setReverbPreset,
      setReverbWet,
      previewNote,
      previewInstrumentNoteOn,
      previewPartNoteOn,
      previewInstrumentNoteOff,
      previewInstrumentAllNotesOff,
      previewPercussion,
      previewChord,
      measureBeatToSeconds,
      setEnsembleLayer,
      setAirEQGain,
      setLimiterThreshold,
      setLimiterRatio,
      applyLayerPan,
      getAudioExportSettings,
    }),
    [
      play,
      pause,
      stop,
      releaseAudio,
      seek,
      seekScorePosition,
      setSelectionPartIds,
      setSelectionStaffCount,
      setTempo,
      setVolume,
      setMetronomeVolume,
      toggleMetronome,
      toggleCountIn,
      setLoop,
      clearLoop,
      applyMix,
      setVstMutedParts,
      applySpatialPosition,
      applySpatialListener,
      setReverbPreset,
      setReverbWet,
      previewNote,
      previewInstrumentNoteOn,
      previewPartNoteOn,
      previewInstrumentNoteOff,
      previewInstrumentAllNotesOff,
      previewPercussion,
      previewChord,
      measureBeatToSeconds,
      setEnsembleLayer,
      setAirEQGain,
      setLimiterThreshold,
      setLimiterRatio,
      applyLayerPan,
      getAudioExportSettings,
    ],
  );

  // Publish the latest action closures into the zustand store so consumers
  // (TransportBar, MixerPanel, ...) see live engine-bound actions.
  useEffect(() => {
    setPlaybackActions(actionsValue);
  }, [actionsValue]);

  return <>{children}</>;
}
