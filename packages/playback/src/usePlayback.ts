/**
 * usePlayback — zustand-backed store + consumer hooks for the playback
 * state machine.
 *
 * The PlaybackProvider (in PlaybackContext.tsx) owns the audio engine
 * refs and the per-render set of action closures. It writes both `state`
 * (via dispatchPlayback) and `actions` (via setPlaybackActions) into the
 * module-level zustand store. Consumers (TransportBar, MixerPanel, ...)
 * read via the hooks below.
 */

import { DEFAULT_LISTENER_POSITION } from "@viritura/audio";
import { create } from "zustand";
import { audioExportSettings, createMixerSettings, masterFxSettings } from "./mixerSettings";
import {
  initialPlaybackState,
  playbackReducer,
  type PlaybackAction,
  type PlaybackActions,
  type PlaybackState,
} from "./playbackReducer";

// ═══════════════════════════════════════════
// Fallback actions (no-provider environments like Storybook)
// ═══════════════════════════════════════════

const noop = () => {};
const noopAsync = async () => {};

const FALLBACK_ACTIONS: PlaybackActions = {
  play: noopAsync,
  pause: noop,
  stop: noop,
  releaseAudio: noopAsync,
  seek: noop,
  seekScorePosition: noop,
  setSelectionPartIds: noop,
  setSelectionStaffCount: noop,
  setTempo: noop,
  setVolume: noop,
  setMetronomeVolume: noop,
  toggleMetronome: noop,
  toggleCountIn: noop,
  setLoop: noop,
  clearLoop: noop,
  applyMix: noop,
  setVstMutedParts: noop,
  applySpatialPosition: noop,
  applySpatialListener: noop,
  setReverbPreset: noopAsync,
  setReverbWet: noop,
  previewNote: noop,
  previewInstrumentNoteOn: noopAsync,
  previewPartNoteOn: noopAsync,
  previewInstrumentNoteOff: noop,
  previewInstrumentAllNotesOff: noop,
  previewPercussion: noopAsync,
  previewChord: noopAsync,
  measureBeatToSeconds: () => null,
  setEnsembleLayer: noop,
  setAirEQGain: noop,
  setLimiterThreshold: noop,
  setLimiterRatio: noop,
  setRoomReflectionLevel: noop,
  applyLayerPan: noop,
  getAudioExportSettings: (partCount) =>
    audioExportSettings(createMixerSettings(), DEFAULT_LISTENER_POSITION, partCount),
  getMasterFxSettings: () => masterFxSettings(createMixerSettings()),
};

// ═══════════════════════════════════════════
// Zustand store
// ═══════════════════════════════════════════

interface PlaybackStore {
  state: PlaybackState;
  actions: PlaybackActions;
  _dispatch: (action: PlaybackAction) => void;
  _setActions: (actions: PlaybackActions) => void;
}

const usePlaybackStore = create<PlaybackStore>()((set) => ({
  state: initialPlaybackState(),
  actions: FALLBACK_ACTIONS,
  _dispatch: (action: PlaybackAction) =>
    set((s: PlaybackStore) => {
      const next = playbackReducer(s.state, action);
      return next === s.state ? s : { ...s, state: next };
    }),
  _setActions: (actions: PlaybackActions) => set((s: PlaybackStore) => (s.actions === actions ? s : { ...s, actions })),
}));

/** Dispatch a playback action — called from the provider and tests. */
export function dispatchPlayback(action: PlaybackAction): void {
  usePlaybackStore.getState()._dispatch(action);
}

/** Install the live action object from the provider (replaces fallbacks). */
export function setPlaybackActions(actions: PlaybackActions): void {
  usePlaybackStore.getState()._setActions(actions);
}

// ═══════════════════════════════════════════
// Hooks
// ═══════════════════════════════════════════

/** Read-only access to the current playback state. */
export function usePlaybackState(): PlaybackState {
  return usePlaybackStore((s: PlaybackStore) => s.state);
}

/** Access playback control actions. */
export function usePlaybackActions(): PlaybackActions {
  return usePlaybackStore((s: PlaybackStore) => s.actions);
}

/**
 * Identity-stable actions that forward to the provider's latest closures.
 *
 * The provider rebuilds score-dependent actions whenever the working score
 * changes, so `usePlaybackActions` re-renders its consumer at the start of
 * every edit. Event handlers and listeners that only call actions should use
 * these instead. Effects that must re-run when the provider installs new
 * actions still need `usePlaybackActions`.
 */
export const latestPlaybackActions: PlaybackActions = Object.fromEntries(
  (Object.keys(FALLBACK_ACTIONS) as (keyof PlaybackActions)[]).map((key) => [
    key,
    (...args: unknown[]) => (usePlaybackStore.getState().actions[key] as (...forwarded: unknown[]) => unknown)(...args),
  ]),
) as unknown as PlaybackActions;

/**
 * Non-reactive read of playback state and actions.
 *
 * For consumers that need the transport's current position on their own clock
 * (the video synchronizer samples it every animation frame) rather than through
 * a React subscription. Subscribing would re-render the consumer at the
 * playhead's 60 Hz update rate purely to read a number.
 */
export function getPlaybackSnapshot(): { state: PlaybackState; actions: PlaybackActions } {
  const store = usePlaybackStore.getState();
  return { state: store.state, actions: store.actions };
}

/**
 * Observe transport status transitions without subscribing to playhead updates.
 * Returns an unsubscribe function.
 */
export function subscribePlaybackStatus(listener: (status: PlaybackState["status"]) => void): () => void {
  return usePlaybackStore.subscribe((next, previous) => {
    if (next.state.status !== previous.state.status) listener(next.state.status);
  });
}
