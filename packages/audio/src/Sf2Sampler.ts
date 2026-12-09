/**
 * Sf2Sampler — SoundFont2-based sampler using spessasynth_lib.
 *
 * Wraps spessasynth_lib's WorkletSynthesizer to implement the ISampler interface.
 * Each Sf2Sampler instance is assigned a MIDI channel and GM program number,
 * so multiple parts can share a single synthesizer with different instrument sounds.
 *
 * Usage:
 *   const synth = await Sf2Synth.create(audioContext, sf2Buffer);
 *   const sampler = new Sf2Sampler(synth, 0, 0); // channel 0, program 0 (piano)
 *   sampler.noteOn(60, 100); // play middle C
 */

import type { ISampler } from "./types";
import { cancelScheduledNotes, registerSchedulingWorklet } from "./sf2Scheduling";

// spessasynth_lib types — imported dynamically to avoid bundling issues
// The actual WorkletSynthesizer is loaded at runtime
/** Options for scheduling synth events at a precise audio-context time. */
interface SynthEventOptions {
  time: number;
}

interface SamplerSynthLike {
  noteOn(channel: number, midiNote: number, velocity: number, eventOptions?: SynthEventOptions): void;
  noteOff(channel: number, midiNote: number, eventOptions?: SynthEventOptions): void;
  programChange(channel: number, programNumber: number): void;
  controllerChange(channel: number, cc: number, value: number, eventOptions?: SynthEventOptions): void;
  /** Send raw MIDI bytes with optional timing (used for timed program changes). */
  sendMessage(message: Iterable<number>, channelOffset?: number, eventOptions?: SynthEventOptions): void;
  /** Per-channel handles. Drum-mode is toggled via `midiChannels[ch].setDrums(isDrum)`
   *  in spessasynth_lib >=4.3 — there is no synth-level `setDrums`. Spessasynth does
   *  NOT auto-set channel 9 to drums, so we flip it explicitly. */
  midiChannels: {
    setDrums(isDrum: boolean): void;
    setSystemParameter(parameter: "isMuted", value: boolean): void;
  }[];
}

interface SpessaSynthLike extends SamplerSynthLike {
  stopAll(force?: boolean): void;
  connect(node: AudioNode): AudioNode;
  connectChannel(targetNode: AudioNode, channelNumber: number): AudioNode;
  disconnectChannel(targetNode: AudioNode, channelNumber: number): void;
  isReady: Promise<unknown>;
  soundBankManager: {
    addSoundBank(buffer: ArrayBuffer, id: string, bankOffset?: number): Promise<void>;
  };
  presetList: unknown[];
  destroy?(): void;
}

export interface Sf2SamplerBackend {
  readonly synth: SamplerSynthLike;
  readonly context?: Pick<AudioContext, "state" | "resume">;
  cancelScheduledNotes(channels: readonly number[], fromAudioTime: number, allMidi?: boolean): void;
}

/** Track per-synth channel configuration so multiple Sf2Sampler instances
 *  targeting the same synth+channel don't re-issue setDrums/programChange.
 *  For the drum channel we also remember which kit program is currently
 *  loaded, so switching kits (e.g. Standard → Orchestra) re-initializes. */
const configuredDrumChannels = new WeakMap<object, Map<number, number>>();
const configuredMelodicChannels = new WeakMap<object, Map<number, number>>();

/** Live SF2 synth instances and the SoundFont copies they were given. */
export interface Sf2MemoryStats {
  liveSynths: number;
  soundBankBytes: number;
}

const liveSynthStats: Sf2MemoryStats = { liveSynths: 0, soundBankBytes: 0 };

/** Snapshot of undestroyed synths, for memory diagnostics. */
export function getSf2MemoryStats(): Sf2MemoryStats {
  return { ...liveSynthStats };
}

/**
 * Shared SF2 synthesizer singleton.
 * Multiple Sf2Sampler instances share one synth, each using a different MIDI channel.
 */
export class Sf2Synth {
  /**
   * Intermediate GainNode between the synth and its output.
   * Callers connect this to their desired destination (PannerNode, reverb send, etc.).
   * NOT connected to ctx.destination by default — the caller must wire routing.
   */
  public readonly outputNode: GainNode;
  private destroyed = false;
  private readonly dryChannelConnections = new Map<number, Set<AudioNode>>();

  private constructor(
    public readonly synth: SpessaSynthLike,
    public readonly context: AudioContext,
    outputNode: GainNode,
    private readonly schedulingPort: MessagePort,
    private readonly soundBankBytes: number,
  ) {
    this.outputNode = outputNode;
    liveSynthStats.liveSynths++;
    liveSynthStats.soundBankBytes += soundBankBytes;
  }

  /**
   * Create a new SF2 synth instance and load a SoundFont.
   * @param audioContext Web Audio AudioContext
   * @param sf2Buffer The SF2 file data as ArrayBuffer
   * @param outputNode Optional output node (defaults to destination)
   */
  static async create(audioContext: AudioContext, sf2Buffer: ArrayBuffer, _outputNode?: AudioNode): Promise<Sf2Synth> {
    const spessasynth = await import("spessasynth_lib");

    // Resolve worklet URL relative to the app's base path so it works in dev
    // ("/") and the deployed site (e.g. "/app/"). Vite replaces
    // `import.meta.env.BASE_URL` at build time; fall back to "/" elsewhere.
    const baseUrl = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? "/";
    const workletUrl = `${baseUrl}sounds/viritura-sf2-processor.js`;

    await registerSchedulingWorklet(audioContext, workletUrl);
    let schedulingPort: MessagePort | undefined;
    const synth = new spessasynth.WorkletSynthesizer(audioContext, {
      audioNodeCreators: {
        worklet(context, name, options) {
          const node = new AudioWorkletNode(context, name, options);
          schedulingPort = node.port;
          return node;
        },
      },
    });
    if (!schedulingPort) throw new Error("SF2 worklet did not expose its scheduling port");

    // Route synth through an intermediate GainNode for flexible routing.
    // The caller connects sf2.outputNode to PannerNode / reverb / destination.
    const outputGain = audioContext.createGain();
    synth.connect(outputGain);

    // Wait for the synth worklet to be fully initialized
    await synth.isReady;
    // The visible room graph owns reverb; presets must not add hidden effects.
    synth.setSystemParameter("effectsEnabled", false);

    // CRITICAL: Must .slice() the buffer for WorkletSynthesizer
    // Worklet buffers cannot be transferred twice
    const bufferCopy = sf2Buffer.slice(0);
    // Read before loading: the worklet transfer detaches the copy.
    const soundBankBytes = bufferCopy.byteLength;
    await synth.soundBankManager.addSoundBank(bufferCopy, "default");
    console.log("[Sf2Synth] SoundBank loaded with", synth.presetList.length, "presets");

    return new Sf2Synth(synth as unknown as SpessaSynthLike, audioContext, outputGain, schedulingPort, soundBankBytes);
  }

  /** Cancel queued notes, or all queued MIDI when retiring a transport run. */
  cancelScheduledNotes(channels: readonly number[], fromAudioTime: number, allMidi = false): void {
    cancelScheduledNotes(this.schedulingPort, channels, fromAudioTime, allMidi);
  }

  /**
   * Connect one dry, stereo channel stem. Do not also route `outputNode` into
   * the same mix: that node contains the complete synth mix and would double
   * every connected channel. Channel stems are valid only with synth effects
   * disabled and channels 0–15; SpessaSynth documents these outputs as
   * visualization buffers.
   */
  connectDryChannel(channel: number, targetNode: AudioNode): AudioNode {
    if (!Number.isInteger(channel) || channel < 0 || channel > 15) {
      throw new RangeError(`Dry channel outputs support MIDI channels 0–15, received ${channel}`);
    }
    this.synth.connectChannel(targetNode, channel);
    const destinations = this.dryChannelConnections.get(channel) ?? new Set<AudioNode>();
    destinations.add(targetNode);
    this.dryChannelConnections.set(channel, destinations);
    return targetNode;
  }

  /** Disconnect a dry channel from one destination. */
  disconnectDryChannel(channel: number, targetNode: AudioNode): void {
    const destinations = this.dryChannelConnections.get(channel);
    if (!destinations?.has(targetNode)) {
      throw new Error(`No dry channel ${channel} connection exists for the requested destination`);
    }
    this.synth.disconnectChannel(targetNode, channel);
    destinations.delete(targetNode);
    if (destinations.size === 0) this.dryChannelConnections.delete(channel);
  }

  /**
   * Force the synth's audio worklet to fully ingest all queued setup
   * messages (preset selection, setDrums, programChange, SoundBank
   * resolution) and prime sample lookup tables for any channels we plan to
   * use. Without this, the first `noteOn` after a fresh `Sf2Synth.create()`
   * can race the worklet's message queue and either drop the note or play
   * the default piano preset.
   *
   * The warm-up plays a silent (volume=0 on this synth's outputNode is not
   * suitable since it would mute legitimate notes too \u2014 instead we use
   * velocity 1 with an immediate noteOff scheduled in the past so no audio
   * actually reaches the speakers) note on each requested channel, then
   * awaits two audio quanta (\u2248 5ms at 48kHz/128-sample quantum) so the
   * worklet has guaranteed processed the messages and selected presets.
   */
  async warmUp(channels: readonly number[]): Promise<void> {
    if (channels.length === 0) return;
    const ctx = this.context;
    // Schedule a noteOn slightly in the past (so any sample that does play
    // is already finished) followed immediately by a noteOff. The
    // round-trip forces the worklet to look up the preset + sample for the
    // channel, which is the slow path that causes the first real note to
    // race.
    const past = Math.max(0, ctx.currentTime - 0.05);
    for (const ch of channels) {
      try {
        this.synth.noteOn(ch, 60, 1, { time: past });
        this.synth.noteOff(ch, 60, { time: past });
      } catch {
        // Best-effort; warm-up failure should never break playback.
      }
    }
    // Wait two audio quanta worth of wall time for the worklet to drain.
    // 128 samples / 48000 Hz \u2248 2.7ms; allow a little extra slack.
    await new Promise<void>((resolve) => setTimeout(resolve, 10));
  }

  /** Clean up the synth. */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    liveSynthStats.liveSynths--;
    liveSynthStats.soundBankBytes -= this.soundBankBytes;
    for (const [channel, destinations] of this.dryChannelConnections) {
      for (const targetNode of destinations) this.synth.disconnectChannel(targetNode, channel);
    }
    this.dryChannelConnections.clear();
    if (this.synth.destroy) {
      this.synth.destroy();
    }
    this.outputNode.disconnect();
  }
}

/**
 * Pool of SF2 synth instances. Each handles 15 usable MIDI channels (0-8, 10-15).
 * Automatically creates new synth instances when channels are exhausted.
 */
export class Sf2SynthPool {
  private readonly synths: Sf2Synth[] = [];
  private readonly context: AudioContext;
  private readonly buffer: ArrayBuffer;
  private channelsUsed = 0;

  private constructor(context: AudioContext, buffer: ArrayBuffer, firstSynth: Sf2Synth) {
    this.context = context;
    this.buffer = buffer;
    this.synths.push(firstSynth);
  }

  static async create(context: AudioContext, buffer: ArrayBuffer): Promise<Sf2SynthPool> {
    const synth = await Sf2Synth.create(context, buffer);
    return new Sf2SynthPool(context, buffer, synth);
  }

  /** Get the output node of the first synth (for shared routing). */
  get outputNode(): GainNode {
    return this.synths[0]!.outputNode;
  }

  /** Allocate the next available synth + channel pair. Always succeeds. */
  async allocate(gmProgram: number): Promise<{ synth: Sf2Synth; channel: number }> {
    const USABLE_CHANNELS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15];
    const synthIndex = Math.floor(this.channelsUsed / USABLE_CHANNELS.length);
    const channelIndex = this.channelsUsed % USABLE_CHANNELS.length;
    this.channelsUsed++;

    // Create a new synth instance if needed
    while (synthIndex >= this.synths.length) {
      const newSynth = await Sf2Synth.create(this.context, this.buffer);
      // Connect new synth's output to the same routing as the first
      newSynth.outputNode.connect(this.synths[0]!.outputNode);
      this.synths.push(newSynth);
      console.log(`[Sf2Pool] Created synth instance ${this.synths.length} for overflow channels`);
    }

    const synth = this.synths[synthIndex]!;
    const channel = USABLE_CHANNELS[channelIndex]!;
    synth.synth.programChange(channel, gmProgram);
    return { synth, channel };
  }

  /** Destroy all synth instances. */
  destroy(): void {
    for (const s of this.synths) s.destroy();
    this.synths.length = 0;
    this.channelsUsed = 0;
  }
}

/** Standard GS drum kit (rock-flavored BD/snare/hi-hat etc.). */
export const DRUM_KIT_STANDARD = 0;
/** Orchestra drum kit (concert BD/snare, chromatic timpani F2–F4,
 *  concert cymbals, applause, sleighbells, etc.). Bank 128 program 48
 *  in any GS-compliant SF2 — confirmed present in Shan-SGM-Pro-15.sf2.
 *
 *  Note: the Ethnic kit (program 49) holds the Big Gong (key 45) used for
 *  orchestral Tam-tam, which this kit lacks (its 41–53 range is chromatic
 *  timpani). Components borrow it via the `drumKit` kit-component extension,
 *  which flows through the timeline as `MidiEvent.drumKitProgram`. */
export const DRUM_KIT_ORCHESTRA = 48;

export interface Sf2SamplerOptions {
  /** When set, every noteOn/noteOff is remapped to this MIDI number. Used
   *  for single-drum unpitched percussion (snare, bass drum, etc.) where the
   *  written pitch is just a placeholder on the percussion staff. */
  fixedMidiNote?: number;
  /** GS drum-kit program to load on channel 9. Ignored on melodic channels.
   *  Defaults to {@link DRUM_KIT_STANDARD}. Use {@link DRUM_KIT_ORCHESTRA}
   *  for concert percussion (real concert BD/SD, chromatic timpani samples,
   *  concert cymbals, etc.). */
  drumKitProgram?: number;
  /** Configure this sampler's primary channel as a drum channel. Internal
   *  playback lanes are free to use any physical synth channel; channel 9 is
   *  only an external-MIDI convention. */
  isDrum?: boolean;
  /** Secondary drum channels for kit-component sound overrides: maps a GS
   *  drum-kit program (bank 128) to a dedicated MIDI channel pre-configured as
   *  drums with that program. A `noteOn`/`noteOff` whose `altKitProgram` matches
   *  a key plays on that channel instead of the primary one, letting one
   *  percussion part borrow a sound from another kit (e.g. a Tam-tam/Big Gong
   *  from the Ethnic kit). */
  altKitChannels?: ReadonlyMap<number, number>;
}

/**
 * Per-part SF2 sampler that implements ISampler.
 * Each instance uses a dedicated MIDI channel with a specific GM program.
 */
export class Sf2Sampler implements ISampler {
  private readonly synth: SamplerSynthLike;
  private readonly sf2Synth: Sf2SamplerBackend;
  private readonly channel: number;
  /** Baseline GM program this part was created with. Restored by
   *  {@link resetTechniqueState} to undo a pizz/arco program swap. */
  private readonly baselineProgram: number;
  /** When set, every noteOn/noteOff is remapped to this MIDI number. Used
   *  for single-drum unpitched percussion (snare, bass drum, etc.) where the
   *  written pitch is just a placeholder on the percussion staff. */
  private readonly fixedMidiNote?: number;
  /** Alt drum-kit program → dedicated channel, for kit-component sound
   *  overrides (e.g. a Tam-tam borrowed from the Ethnic kit). Empty for
   *  parts without overrides. */
  private readonly altKitChannels: ReadonlyMap<number, number>;
  private readonly isDrum: boolean;
  private detuneCents = 0;
  private bendRange = 2;
  private rpnMsb = 127;
  private rpnLsb = 127;

  constructor(
    sf2Synth: Sf2SamplerBackend,
    channel: number,
    gmProgram: number,
    fixedMidiNoteOrOptions?: number | Sf2SamplerOptions,
  ) {
    // Back-compat: callers used to pass `fixedMidiNote` as the 4th arg.
    const opts: Sf2SamplerOptions =
      typeof fixedMidiNoteOrOptions === "number"
        ? { fixedMidiNote: fixedMidiNoteOrOptions }
        : (fixedMidiNoteOrOptions ?? {});
    const drumKitProgram = opts.drumKitProgram ?? DRUM_KIT_STANDARD;
    this.synth = sf2Synth.synth;
    this.sf2Synth = sf2Synth;
    this.channel = channel;
    this.baselineProgram = gmProgram;
    this.fixedMidiNote = opts.fixedMidiNote;
    this.altKitChannels = opts.altKitChannels ?? new Map();
    this.isDrum = opts.isDrum ?? channel === 9;

    // Channel 9 is reserved for percussion in GM, but spessasynth does NOT
    // auto-configure channel 9 as drums — we have to flip it explicitly,
    // otherwise the channel plays the default melodic preset (piano).
    //
    // CRITICAL: When multiple Sf2Sampler instances target the same
    // (synth, channel) pair (e.g. several percussion parts sharing one
    // section synth), repeated setDrums/programChange calls can interact
    // badly with spessasynth's internal worklet state and silence the
    // channel. Cache configuration per synth instance so the channel is
    // only set up once.
    const synthKey = sf2Synth as unknown as object;
    if (this.isDrum) {
      let drumChans = configuredDrumChannels.get(synthKey);
      if (!drumChans) {
        drumChans = new Map<number, number>();
        configuredDrumChannels.set(synthKey, drumChans);
      }
      // Only re-initialize when this channel hasn't been set up yet OR
      // when the requested kit differs from what's currently loaded.
      // NOTE: All percussion parts in a section share this single channel 9.
      // If two parts disagree on the kit, last-init-wins. See the
      // PlaybackContext heuristic for how we pick a kit per score.
      if (drumChans.get(channel) !== drumKitProgram) {
        this.synth.midiChannels[channel]?.setDrums(true);
        this.synth.programChange(channel, drumKitProgram);
        drumChans.set(channel, drumKitProgram);
      }
    } else {
      let melChans = configuredMelodicChannels.get(synthKey);
      if (!melChans) {
        melChans = new Map<number, number>();
        configuredMelodicChannels.set(synthKey, melChans);
      }
      if (melChans.get(channel) !== gmProgram) {
        this.synth.programChange(this.channel, gmProgram);
        melChans.set(channel, gmProgram);
      }
    }

    // Configure any secondary drum channels for kit-component sound overrides
    // (e.g. a Tam-tam borrowed from the Ethnic kit). Each is flipped to drum
    // mode and loaded with its kit program, cached per synth like channel 9.
    if (this.altKitChannels.size > 0) {
      let drumChans = configuredDrumChannels.get(synthKey);
      if (!drumChans) {
        drumChans = new Map<number, number>();
        configuredDrumChannels.set(synthKey, drumChans);
      }
      for (const [program, altChannel] of this.altKitChannels) {
        if (drumChans.get(altChannel) !== program) {
          this.synth.midiChannels[altChannel]?.setDrums(true);
          this.synth.programChange(altChannel, program);
          drumChans.set(altChannel, program);
        }
      }
    }
  }

  /** Resolve the channel a note should play on, honoring a kit-component sound
   *  override (alt drum kit) when one is configured. */
  private resolveChannel(altKitProgram?: number): number {
    if (altKitProgram !== undefined) {
      const altChannel = this.altKitChannels.get(altKitProgram);
      if (altChannel !== undefined) return altChannel;
    }
    return this.channel;
  }

  noteOn(midiNote: number, velocity: number, time?: number, altKitProgram?: number): void {
    if (this.sf2Synth.context?.state === "suspended") {
      void this.sf2Synth.context.resume();
    }
    const note = this.fixedMidiNote ?? midiNote;
    const channel = this.resolveChannel(altKitProgram);
    if (time !== undefined) {
      this.synth.noteOn(channel, note, velocity, { time });
    } else {
      this.synth.noteOn(channel, note, velocity);
    }
  }

  noteOff(midiNote: number, time?: number, altKitProgram?: number): void {
    const note = this.fixedMidiNote ?? midiNote;
    const channel = this.resolveChannel(altKitProgram);
    if (time !== undefined) {
      this.synth.noteOff(channel, note, { time });
    } else {
      this.synth.noteOff(channel, note);
    }
  }

  allNotesOff(): void {
    // A warm restart must not inherit future programs/controllers from the
    // previous run. FIFO cancellation precedes panic and preview unmuting.
    this.sf2Synth.cancelScheduledNotes([...new Set([this.channel, ...this.altKitChannels.values()])], -Infinity, true);
    this.sendPitchBend(8192, undefined, 2);
    for (const channel of new Set([this.channel, ...this.altKitChannels.values()])) {
      this.synth.controllerChange(channel, 120, 0);
      this.synth.controllerChange(channel, 123, 0);
    }
    this.setPlaybackMuted(false);
  }

  /** Remove queued notes and bend state without changing active voices,
   * playback mute, programs, or unrelated controller queues. */
  cancelScheduledNotes(fromAudioTime: number): void {
    this.sf2Synth.cancelScheduledNotes([...new Set([this.channel, ...this.altKitChannels.values()])], fromAudioTime);
  }

  setPlaybackMuted(muted: boolean): void {
    for (const channel of [this.channel, ...this.altKitChannels.values()]) {
      this.synth.midiChannels[channel]?.setSystemParameter("isMuted", muted);
      // Filter toggles retain queued MIDI; only transport exit cancels it.
      if (muted) this.synth.controllerChange(channel, 120, 0);
    }
  }

  /** Set volume via 14-bit CC 7/39 (Channel Volume MSB/LSB). */
  setVolume(volume: number): void {
    const value = Math.round(Math.max(0, Math.min(1, volume)) * 0x3fff);
    for (const channel of [this.channel, ...this.altKitChannels.values()]) {
      this.synth.controllerChange(channel, 7, value >> 7);
      this.synth.controllerChange(channel, 39, value & 0x7f);
    }
  }

  /** Set pan via CC 10 (Pan). */
  setPan(pan: number): void {
    // MIDI pan: 0=left, 64=center, 127=right
    const midiPan = Math.round((pan + 1) * 63.5);
    for (const channel of [this.channel, ...this.altKitChannels.values()]) {
      this.synth.controllerChange(channel, 10, midiPan);
    }
  }

  /** Change the GM program for this channel. */
  setProgram(program: number, time?: number): void {
    if (this.isDrum) return;
    if (time !== undefined) {
      this.synth.sendMessage([0xc0 | (this.channel % 16), program], this.channel - (this.channel % 16), { time });
    } else {
      this.synth.programChange(this.channel, program);
    }
  }

  /**
   * Send a raw MIDI control change (CC) on this channel, optionally scheduled.
   * Used by timeline control events (e.g. con sord. filter via CC 74/71/11).
   */
  sendControl(cc: number, value: number, time?: number): void {
    const v = Math.max(0, Math.min(127, Math.round(value)));
    if (cc === 101) this.rpnMsb = v;
    if (cc === 100) this.rpnLsb = v;
    if (cc === 6 && this.rpnMsb === 0 && this.rpnLsb === 0) this.bendRange = Math.max(1, v);
    for (const channel of new Set([this.channel, ...this.altKitChannels.values()])) {
      if (time !== undefined) {
        this.synth.controllerChange(channel, cc, v, { time });
      } else {
        this.synth.controllerChange(channel, cc, v);
      }
    }
  }

  sendPitchBend(value: number, time?: number, range?: number): void {
    if (range !== undefined && range !== this.bendRange) {
      this.sendControl(101, 0, time);
      this.sendControl(100, 0, time);
      this.sendControl(6, range, time);
      this.sendControl(38, 0, time);
      this.sendControl(101, 127, time);
      this.sendControl(100, 127, time);
    }
    const bend = Math.max(0, Math.min(16383, Math.round(value + (this.detuneCents * 8192) / (100 * this.bendRange))));
    this.synth.sendMessage(
      [0xe0 | (this.channel % 16), bend & 0x7f, (bend >> 7) & 0x7f],
      this.channel - (this.channel % 16),
      time === undefined ? undefined : { time },
    );
  }

  /**
   * Restore this channel to its baseline instrument + neutral technique
   * filter, undoing any pizz/arco program swap or con sord. filter left over
   * from a prior region or a previous playback. Applied immediately when
   * playback (re)starts, before the chased state for the start point is set.
   *
   * Mixer-owned controllers (CC 7 volume, CC 10 pan) are deliberately NOT
   * reset — those are owned by the mixer, not the technique system.
   */
  resetTechniqueState(): void {
    if (this.isDrum) return;
    this.synth.programChange(this.channel, this.baselineProgram);
    // Neutral technique filter: CC 74 brightness, CC 71 resonance, CC 11 expression.
    this.synth.controllerChange(this.channel, 74, 64);
    this.synth.controllerChange(this.channel, 71, 64);
    this.synth.controllerChange(this.channel, 11, 127);
    this.sendPitchBend(8192, undefined, 2);
  }

  resetInstrument(time?: number): void {
    if (this.isDrum) return;
    this.setProgram(this.baselineProgram, time);
    this.sendControl(74, 64, time);
    this.sendControl(71, 64, time);
  }

  /**
   * Apply micro-detuning via MIDI pitch bend.
   * Assumes the default pitch bend range of ±2 semitones (200 cents).
   * @param cents — detuning in cents (e.g. +5 or -5)
   */
  setDetune(cents: number): void {
    // Pitch bend: 14-bit value, center = 8192, range = ±200 cents (±2 semitones)
    this.detuneCents = cents;
    this.sendPitchBend(8192);
  }

  dispose(): void {
    this.allNotesOff();
  }
}
