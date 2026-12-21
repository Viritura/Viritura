import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button, TooltipPrimitives } from "@viritura/ui";
import type { Part, Score } from "@viritura/core";
import { BarInstrumentChangeDialogHost, switchToInstrument } from "../../instrumentChanges";
import { getCatalogInstrument } from "../../score/InstrumentCatalog";
import { createDocumentStore } from "../../store/documentStore";

function emptyPart(id: string, name: string, instrumentId: string, extra: Partial<Part> = {}): Part {
  return {
    id,
    name,
    _x: { viritura: { instrumentId } },
    measures: Array.from({ length: 3 }, () => ({ sequences: [{ content: [] }] })),
    ...extra,
  };
}

const GLOBAL: Score["global"] = {
  measures: [{ id: "m1", time: { count: 4, unit: 4 } }, { id: "m2" }, { id: "m3" }],
};

/** One flute player who has not doubled yet. */
const SINGLE_PLAYER: Score = {
  mnx: { version: 1 },
  global: GLOBAL,
  parts: [emptyPart("fl", "Flute", "wind.flutes.flute")],
};

/** A flute player who also plays piccolo in bar 3. */
const FLUTE_PICCOLO: Score = {
  ...SINGLE_PLAYER,
  parts: [
    emptyPart("fl", "Flute", "wind.flutes.flute"),
    emptyPart("picc", "Piccolo", "wind.flutes.flute.piccolo", {
      transposition: { interval: { halfSteps: -12, staffDistance: -7 } },
    }),
  ],
  performers: [
    {
      parts: ["fl", "picc"],
      instrumentChanges: [
        { location: { measure: "m1", position: { fraction: [0, 1] } }, part: "fl" },
        { location: { measure: "m3", position: { fraction: [0, 1] } }, part: "picc" },
      ],
    },
  ],
};

/** A horn player crooked in F who changes to E-flat at bar 2, with custom labels. */
const HORN_CROOK: Score = {
  ...SINGLE_PLAYER,
  parts: [
    emptyPart("hn-f", "Horn", "brass.french-horn", { transposition: { interval: { halfSteps: 7, staffDistance: 4 } } }),
    {
      ...emptyPart("hn-eb", "Horn", "brass.french-horn", {
        transposition: { interval: { halfSteps: 9, staffDistance: 5 } },
      }),
      measures: [
        { sequences: [{ content: [] }] },
        {
          sequences: [{ content: [] }],
          condensingLabels: [
            { slot: "entry", text: "Muta in E♭" },
            { slot: "reminder", text: "Prepare E♭ crook" },
          ],
        },
        { sequences: [{ content: [] }] },
      ],
    },
  ],
  performers: [
    {
      parts: ["hn-f", "hn-eb"],
      instrumentChanges: [
        { location: { measure: "m1", position: { fraction: [0, 1] } }, part: "hn-f" },
        { location: { measure: "m2", position: { fraction: [0, 1] } }, part: "hn-eb" },
      ],
    },
  ],
};

/** The score after "Add another instrument" picked `instrumentId` for bar 2. */
function afterAdding(score: Score, instrumentId: string): Score {
  return switchToInstrument(score, { partIndex: 0, measureIndex: 1 }, getCatalogInstrument(instrumentId)!).score;
}

const SELECTION = {
  kind: "measure",
  startPartIndex: 0,
  endPartIndex: 0,
  startStaffIndex: 0,
  endStaffIndex: 0,
  startMeasure: 1,
  endMeasure: 1,
} as const;

function savedSummary(score: Score): string {
  return JSON.stringify(
    {
      parts: score.parts.map((part) => part.id),
      performers: score.performers,
      labels: score.parts.flatMap((part) =>
        part.measures.flatMap((measure, index) =>
          measure.condensingLabels ? [{ part: part.id, measure: index + 1, labels: measure.condensingLabels }] : [],
        ),
      ),
    },
    null,
    2,
  );
}

function BarChangeStory({ initialScore }: { initialScore: Score }) {
  const [store] = useState(() => {
    const document = createDocumentStore();
    document.setState({ score: structuredClone(initialScore), workingScore: structuredClone(initialScore) });
    return document;
  });
  const [open, setOpen] = useState(true);
  const [saved, setSaved] = useState("");
  return (
    <TooltipPrimitives.Provider>
      <Button onClick={() => setOpen(true)}>Change instrument or tuning in bar 2</Button>
      <BarInstrumentChangeDialogHost
        open={open}
        store={store}
        selection={SELECTION}
        onClose={() => setOpen(false)}
        updateScore={(score) => {
          store.setState({ score, workingScore: score });
          setSaved(savedSummary(score));
        }}
      />
      <pre aria-label="Saved performer">{saved}</pre>
    </TooltipPrimitives.Provider>
  );
}

const meta: Meta = { title: "App/Notation/Bar Instrument Changes", component: BarChangeStory };
export default meta;

/** Pick the piccolo from the player's instruments to switch at bar 2. */
export const PickExistingInstrument: StoryObj = { render: () => <BarChangeStory initialScore={FLUTE_PICCOLO} /> };

/**
 * After "Add another instrument" chose alto flute: it joined the player's
 * instruments and plays from bar 2, so the list now offers three.
 */
export const AddInstrumentAndSwap: StoryObj = {
  render: () => <BarChangeStory initialScore={afterAdding(FLUTE_PICCOLO, "wind.flutes.flute.alto")} />,
};

/** A flute player with one instrument; adding another makes the player a performer. */
export const SinglePlayer: StoryObj = { render: () => <BarChangeStory initialScore={SINGLE_PLAYER} /> };

/** The single flute player after adding piccolo at bar 2: a new performer with both parts. */
export const SinglePlayerBecomesPerformer: StoryObj = {
  render: () => <BarChangeStory initialScore={afterAdding(SINGLE_PLAYER, "wind.flutes.flute.piccolo")} />,
};

/** The horn's E-flat crook is its own part; the change at bar 2 carries custom label and reminder text. */
export const HornCrookAndLabels: StoryObj = { render: () => <BarChangeStory initialScore={HORN_CROOK} /> };

export const HouseStyleHiddenLabels: StoryObj = {
  render: () => (
    <BarChangeStory
      initialScore={{ ...HORN_CROOK, instrumentChangeStyle: { showChangeLabel: false, showAdvanceReminder: false } }}
    />
  ),
};
