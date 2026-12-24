import type { Meta, StoryObj } from "@storybook/react-vite";
import type { Performer } from "@viritura/core";
import instrumentDoubling from "../../../../../../mnx/upstream/examples/instrument-doubling.mnx?raw";
import multiPercussion from "../../../../../../mnx/upstream/examples/multi-percussion.mnx?raw";
import { ScorePreview } from "../../storyFixtures/ScorePreview";

const meta: Meta = {
  title: "MNX Spec/Instruments & Parts/Performers",
  component: ScorePreview,
};
export default meta;

// ---------------------------------------------------------------------------
// Official upstream examples
// ---------------------------------------------------------------------------

export const OfficialInstrumentDoubling: StoryObj = {
  name: "Flute 2 doubling piccolo (official example)",
  render: () => <ScorePreview mnxJson={instrumentDoubling} />,
};

export const OfficialMultiPercussion: StoryObj = {
  name: "Multi-percussion performer (official example)",
  render: () => <ScorePreview mnxJson={multiPercussion} />,
};

// ---------------------------------------------------------------------------
// Switching performers: one player, one part per instrument or tuning
// ---------------------------------------------------------------------------

interface Interval {
  halfSteps: number;
  staffDistance: number;
}

interface LabelOverride {
  slot: "entry" | "reminder";
  text?: string;
  hidden?: boolean;
}

interface PerformerPart {
  id: string;
  name: string;
  shortName?: string;
  interval?: Interval;
  /** Written pitch even in a concert-pitch score, as MNX recommends for octave-transposing instruments. */
  prefersWrittenPitches?: boolean;
  /** Bars (0-based) this part plays; it rests elsewhere. */
  plays: (bar: number) => boolean;
  /** Label overrides at the bar this part takes over. */
  labels?: Record<number, LabelOverride[]>;
}

const half = (step: string, octave: number) => ({ duration: { base: "half" }, notes: [{ pitch: { step, octave } }] });
const PHRASE = [half("C", 5), half("F", 5)];
const SHORT_PHRASE = [half("C", 5), { duration: { base: "half" }, rest: {} }];
const REST = { content: [], fullMeasure: { visualDuration: { base: "whole" } } };

interface PerformerScoreOptions {
  bars: number;
  parts: PerformerPart[];
  /** Bars (0-based) where the performer switches to the named part; bar 0 is the first part. */
  changes: Record<number, string>;
  useWritten?: boolean;
  /** Bars (0-based) the active part plays a short phrase that leaves room for a reminder. */
  shortBars?: readonly number[];
  changeLabelName?: Performer["changeLabelName"];
  extraParts?: unknown[];
  layout?: unknown;
}

function performerScore(options: PerformerScoreOptions): string {
  const changeBars = Object.keys(options.changes).map(Number);
  const measureIds = Array.from({ length: options.bars }, (_, bar) => `m${bar + 1}`);
  return JSON.stringify({
    mnx: { version: 1 },
    global: {
      measures: measureIds.map((id, bar) => ({
        id,
        ...(bar === 0 ? { time: { count: 4, unit: 4 }, key: { fifths: 0 } } : {}),
      })),
    },
    scores: [
      {
        name: options.useWritten === false ? "Concert pitch" : "Written pitch",
        useWritten: options.useWritten ?? true,
        ...(options.layout ? { layout: "condensed" } : {}),
      },
    ],
    parts: [
      ...(options.extraParts ?? []),
      ...options.parts.map((part) => ({
        id: part.id,
        name: part.name,
        ...(part.shortName ? { shortName: part.shortName } : {}),
        ...(part.interval
          ? {
              transposition: {
                interval: part.interval,
                ...(part.prefersWrittenPitches ? { prefersWrittenPitches: true } : {}),
              },
            }
          : {}),
        measures: measureIds.map((_, bar) => ({
          ...(bar === 0 ? { clefs: [{ clef: { sign: "G", staffPosition: -2 } }] } : {}),
          sequences: [part.plays(bar) ? { content: options.shortBars?.includes(bar) ? SHORT_PHRASE : PHRASE } : REST],
          ...(part.labels?.[bar] ? { _x: { viritura: { condensingLabels: part.labels[bar] } } } : {}),
        })),
      })),
    ],
    performers: [
      {
        parts: options.parts.map((part) => part.id),
        instrumentChanges: changeBars.map((bar) => ({
          part: options.changes[bar],
          location: { measure: measureIds[bar], position: { fraction: [0, 1] } },
        })),
        ...(options.changeLabelName ? { _x: { viritura: { changeLabelName: options.changeLabelName } } } : {}),
      },
    ],
    ...(options.layout ? { layouts: [options.layout] } : {}),
  });
}

const ENGLISH_HORN: Interval = { halfSteps: 7, staffDistance: 4 };

function oboeEnglishHorn({
  englishHornLabels,
  ...options
}: Partial<PerformerScoreOptions> & { englishHornLabels?: Record<number, LabelOverride[]> } = {}): string {
  return performerScore({
    bars: 4,
    changes: { 0: "ob", 1: "eh", 3: "ob" },
    parts: [
      { id: "ob", name: "Oboe", shortName: "Ob.", plays: (bar) => bar === 0 || bar === 3 },
      {
        id: "eh",
        name: "English Horn",
        shortName: "E.H.",
        interval: ENGLISH_HORN,
        plays: (bar) => bar === 1 || bar === 2,
        labels: englishHornLabels,
      },
    ],
    ...options,
  });
}

export const OboeEnglishHornWritten: StoryObj = {
  name: "Oboe doubling English horn, written pitch",
  render: () => <ScorePreview mnxJson={oboeEnglishHorn()} />,
};

export const OboeEnglishHornConcert: StoryObj = {
  name: "Oboe doubling English horn, concert pitch",
  render: () => <ScorePreview mnxJson={oboeEnglishHorn({ useWritten: false })} />,
};

export const HiddenChangeLabel: StoryObj = {
  name: "Hidden change label override",
  render: () => (
    <ScorePreview mnxJson={oboeEnglishHorn({ englishHornLabels: { 1: [{ slot: "entry", hidden: true }] } })} />
  ),
};

export const AutomaticLabelsAndReminders: StoryObj = {
  name: "Automatic change labels and advance reminders",
  render: () => <ScorePreview mnxJson={oboeEnglishHorn({ shortBars: [0, 2] })} />,
};

export const ShortEntryLabels: StoryObj = {
  name: "Change warnings and short entry labels",
  render: () => <ScorePreview mnxJson={oboeEnglishHorn({ shortBars: [0, 2], changeLabelName: "short" })} />,
};

export const CustomAdvanceReminder: StoryObj = {
  name: "Custom advance reminder text",
  render: () => (
    <ScorePreview
      mnxJson={oboeEnglishHorn({
        shortBars: [0],
        englishHornLabels: { 1: [{ slot: "reminder", text: "Prepare English horn" }] },
      })}
    />
  ),
};

export const ReminderWithHiddenChangeLabel: StoryObj = {
  name: "Advance reminder with a hidden change label",
  render: () => (
    <ScorePreview
      mnxJson={oboeEnglishHorn({
        shortBars: [0],
        englishHornLabels: {
          1: [
            { slot: "entry", hidden: true },
            { slot: "reminder", text: "Prepare English horn" },
          ],
        },
      })}
    />
  ),
};

export const HiddenReminderWithVisibleChangeLabel: StoryObj = {
  name: "Hidden advance reminder with a visible change label",
  render: () => (
    <ScorePreview
      mnxJson={oboeEnglishHorn({ shortBars: [0], englishHornLabels: { 1: [{ slot: "reminder", hidden: true }] } })}
    />
  ),
};

export const PiccoloFluteDoubling: StoryObj = {
  name: "Piccolo doubling flute and back",
  render: () => (
    <ScorePreview
      mnxJson={performerScore({
        bars: 3,
        changes: { 0: "picc", 1: "fl", 2: "picc" },
        shortBars: [0, 1, 2],
        parts: [
          {
            id: "picc",
            name: "Piccolo",
            shortName: "Picc.",
            interval: { halfSteps: -12, staffDistance: -7 },
            prefersWrittenPitches: true,
            plays: (bar) => bar !== 1,
          },
          { id: "fl", name: "Flute", shortName: "Fl.", plays: (bar) => bar === 1 },
        ],
      })}
    />
  ),
};

export const HornCrookChange: StoryObj = {
  name: "Horn crook change as separate Horn in F and Horn in E\u266d parts",
  render: () => (
    <ScorePreview
      mnxJson={performerScore({
        bars: 3,
        changes: { 0: "hn-f", 1: "hn-eb" },
        parts: [
          { id: "hn-f", name: "Horn", interval: { halfSteps: 7, staffDistance: 4 }, plays: (bar) => bar === 0 },
          {
            id: "hn-eb",
            name: "Horn",
            interval: { halfSteps: 9, staffDistance: 5 },
            plays: (bar) => bar > 0,
            labels: { 1: [{ slot: "entry", text: "Muta in E\u266d" }] },
          },
        ],
      })}
    />
  ),
};

export const ClarinetTuningChange: StoryObj = {
  name: "Clarinet in B\u266d changing to clarinet in C",
  render: () => (
    <ScorePreview
      mnxJson={performerScore({
        bars: 4,
        changes: { 0: "cl-bb", 3: "cl-c" },
        shortBars: [0, 3],
        parts: [
          {
            id: "cl-bb",
            name: "Clarinet",
            shortName: "Cl.",
            interval: { halfSteps: 2, staffDistance: 1 },
            plays: (bar) => bar === 0,
          },
          { id: "cl-c", name: "Clarinet", shortName: "Cl.", plays: (bar) => bar === 3 },
        ],
      })}
    />
  ),
};

export const CondensedOboesWithEnglishHornDoubling: StoryObj = {
  name: "Condensed oboes with an English horn doubling",
  render: () => (
    <ScorePreview
      mnxJson={oboeEnglishHorn({
        extraParts: [
          {
            id: "ob1",
            name: "Oboe",
            shortName: "Ob.",
            measures: Array.from({ length: 4 }, (_, bar) => ({
              ...(bar === 0 ? { clefs: [{ clef: { sign: "G", staffPosition: -2 } }] } : {}),
              sequences: [{ content: PHRASE }],
            })),
          },
        ],
        layout: {
          id: "condensed",
          content: [
            {
              type: "group",
              symbol: "bracket",
              content: [
                {
                  type: "staff",
                  labelRef: { ref: "auto" },
                  sources: [{ part: "ob1" }, { part: "ob" }, { part: "eh" }],
                },
              ],
            },
          ],
        },
      })}
    />
  ),
};

const SAX_MEASURES = ["m1", "m2", "m3", "m4"];

export const SaxophoneChangeAfterMultimeasureRest: StoryObj = {
  name: "Clarinet doubling alto saxophone after a multimeasure rest",
  render: () => (
    <ScorePreview
      mnxJson={JSON.stringify({
        mnx: { version: 1 },
        global: {
          measures: [
            { id: "m1", time: { count: 4, unit: 4 } },
            { id: "m2", _x: { viritura: { rehearsalMark: { text: [{ text: "I" }], style: "boxed" } } } },
            { id: "m3" },
            {
              id: "m4",
              tempos: [{ bpm: 135, value: { base: "quarter" }, _x: { viritura: { text: [{ text: "Blue" }] } } }],
            },
          ],
        },
        scores: [{ name: "Clarinet doubling alto saxophone", multimeasureRests: [{ start: "m2", duration: 2 }] }],
        parts: [
          {
            id: "cl",
            name: "Clarinet",
            shortName: "Cl.",
            measures: SAX_MEASURES.map((_, bar) => ({
              sequences: [
                bar === 0
                  ? {
                      content: [
                        { duration: { base: "half", dots: 1 }, rest: {} },
                        { duration: { base: "eighth" }, notes: [{ pitch: { step: "C", octave: 5 } }] },
                        { duration: { base: "eighth" }, rest: {} },
                      ],
                    }
                  : REST,
              ],
            })),
          },
          {
            id: "asx",
            name: "Alto Saxophone",
            shortName: "A. Sax.",
            transposition: { interval: { halfSteps: 9, staffDistance: 5 } },
            measures: SAX_MEASURES.map((_, bar) => ({
              sequences: [
                bar === 3
                  ? { content: [{ duration: { base: "whole" }, notes: [{ pitch: { step: "C", octave: 5 } }] }] }
                  : REST,
              ],
            })),
          },
        ],
        performers: [
          {
            parts: ["cl", "asx"],
            instrumentChanges: [
              { part: "cl", location: { measure: "m1", position: { fraction: [0, 1] } } },
              { part: "asx", location: { measure: "m4", position: { fraction: [0, 1] } } },
            ],
          },
        ],
      })}
    />
  ),
};

// ---------------------------------------------------------------------------
// Staff labels list every instrument and tuning a performer plays
// ---------------------------------------------------------------------------

function tuningNamesScore(customLabel = false): string {
  const measures = ["m1", "m2", "m3", "m4"];
  const players = [
    {
      id: "horn",
      name: "Horn",
      shortName: "Hn.",
      tunings: [
        { halfSteps: 2, staffDistance: 1 },
        { halfSteps: 14, staffDistance: 8 },
      ],
    },
    {
      id: "clarinet",
      name: "Clarinet",
      shortName: "Cl.",
      tunings: [
        { halfSteps: -3, staffDistance: -2 },
        { halfSteps: 9, staffDistance: 5 },
      ],
    },
  ];
  // Each player alternates tunings at bars 2, 3, and 4.
  const tuningAt = (bar: number) => bar % 2;
  return JSON.stringify({
    mnx: { version: 1 },
    global: { measures: measures.map((id, bar) => ({ id, ...(bar === 0 ? { time: { count: 4, unit: 4 } } : {}) })) },
    parts: players.flatMap((player) =>
      player.tunings.map((interval, tuning) => ({
        id: `${player.id}-${tuning}`,
        name: player.name,
        shortName: player.shortName,
        transposition: { interval },
        measures: measures.map((_, bar) => ({
          ...(bar === 0 ? { clefs: [{ clef: { sign: "G", staffPosition: -2 } }] } : {}),
          sequences: [
            tuningAt(bar) === tuning
              ? { content: [{ duration: { base: "whole" }, notes: [{ pitch: { step: "C", octave: 4 } }] }] }
              : REST,
          ],
        })),
      })),
    ),
    performers: players.map((player) => ({
      parts: [`${player.id}-0`, `${player.id}-1`],
      instrumentChanges: measures.map((measure, bar) => ({
        part: `${player.id}-${tuningAt(bar)}`,
        location: { measure, position: { fraction: [0, 1] } },
      })),
    })),
    layouts: [
      {
        id: "score",
        content: players.map((player, index) => ({
          type: "staff",
          sources: [{ part: `${player.id}-0` }, { part: `${player.id}-1` }],
          labelRef: { ref: "auto" },
          ...(customLabel && index === 0 ? { label: "Horn player" } : {}),
        })),
      },
    ],
    scores: [
      {
        name: "All required instruments and tunings",
        layout: "score",
        useWritten: true,
        pages: [{ systems: [{ measure: "m1" }, { measure: "m3" }] }],
      },
    ],
  });
}

export const OctaveDistinctTunings: StoryObj = {
  name: "Staff labels name every tuning, including octave-distinct ones",
  render: () => <ScorePreview mnxJson={tuningNamesScore()} />,
};

export const AuthoredLayoutLabel: StoryObj = {
  name: "Authored staff label replaces the automatic tuning list",
  render: () => <ScorePreview mnxJson={tuningNamesScore(true)} />,
};
