/**
 * @viritura/playback — score playback runtime.
 *
 * Owns transport state (play/pause/stop/seek/loop), MIDI scheduling,
 * SoundFont sample playback, the metronome, and the playhead overlay
 * painter. Designed to take an MNX score and visible-part list as input
 * and produce both audible playback and a synchronized visual playhead.
 *
 * Internal-use today; intended to be promoted to a public package once
 * @viritura/score-engine ships and we can swap the `score` prop for a
 * `timeline` prop derived from `engine.timeline()`.
 */

export { PlaybackProvider } from "./PlaybackContext";
export type { SoundfontLoader } from "./soundfont";
export { getSoundfontUrl } from "./soundfont";
export { useInstrumentAudition } from "./useInstrumentAudition";
export { usePercussionAudition } from "./usePercussionAudition";
export type { PlaybackPreviewPosition } from "./soundProfileRuntime";
export { getChordPlaybackPart } from "@viritura/midi";
export { exportScoreMidi } from "./midiExport";
export {
  getPlaybackSnapshot,
  latestPlaybackActions,
  subscribePlaybackStatus,
  usePlaybackActions,
  usePlaybackState,
} from "./usePlayback";
export {
  PAN_RANGE,
  DEFAULT_TEMPO,
  DEFAULT_VOLUME,
  MIN_TEMPO,
  MAX_TEMPO,
  SCORE_CHANGE_DEBOUNCE_MS,
  initialPlaybackState,
  playbackReducer,
  type PlayheadPosition,
  type LoopRegion,
  type PartPatchInfo,
  type PlaybackState,
  type PlaybackActions,
  type PlaybackAction,
} from "./playbackReducer";
export type { ScorePosition } from "./playheadResolver";

export { TransportBar } from "./TransportBar";

export { PlayheadOverlay } from "./PlayheadOverlay";
export type { PlayheadRect } from "./PlayheadOverlay";

export { useFollowEnabled, useFollowActions } from "./followStore";
export {
  useTransportVisibilityPreferences,
  useTransportVisibilityActions,
  type TransportVisibilityPreferences,
} from "./transportSettingsStore";
export {
  getMetronomeSound,
  subscribeMetronomeSound,
  useMetronomeSound,
  useMetronomeSoundActions,
} from "./metronomeSettingsStore";

export type { ViewMode } from "./types";

export {
  resolveSoundProfilePickerView,
  type SoundProfilePickerOption,
  type SoundProfilePickerPack,
  type SoundProfilePickerSection,
  type SoundProfilePickerView,
} from "./soundProfileRuntime";

export type { VstTransport, VstPartAssignment, Sf2PartAssignment, VstPreparePlan } from "./vstTransport";

export {
  buildClickSessionProgram,
  describeClickCue,
  ClickSessionTransport,
  type ClickResolutionRule,
  type ClickSessionEngine,
  type ClickSessionOptions,
  type ClickSessionProgram,
  type ClickSessionSource,
  type ClickSessionStatus,
  type ClickSessionTransportOptions,
  type ClickCueInput,
} from "./clickSession";

export {
  exportScoreAudio,
  MP3_BITRATES,
  WAV_BIT_DEPTHS,
  type AudioEncoding,
  type AudioExportOptions,
  type AudioExportResult,
  type AudioExportSettings,
  type AudioPartMix,
  type Mp3Bitrate,
  type WavBitDepth,
} from "./audioExport";
