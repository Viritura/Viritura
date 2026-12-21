import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { ContextMenu, TooltipPrimitives } from "@viritura/ui";
import type { Part, Score } from "@viritura/core";
import { instrumentChangeMenuItem } from "../../components/menuBarItems";
import {
  BarInstrumentDialogHost,
  instrumentChangeMenuState,
  removeSelectedBarInstrumentChange,
  switchSelectedBarInstrument,
  switchToInstrument,
} from "../../instrumentChanges";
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

/** A horn player crooked in F who changes to E-flat at bar 2; the E-flat crook's Setup labels apply. */
const HORN_CROOK: Score = {
  ...SINGLE_PLAYER,
  parts: [
    emptyPart("hn-f", "Horn", "brass.french-horn", { transposition: { interval: { halfSteps: 7, staffDistance: 4 } } }),
    emptyPart("hn-eb", "Horn", "brass.french-horn", {
      transposition: { interval: { halfSteps: 9, staffDistance: 5 } },
      changeLabelText: "Muta in E♭",
      changeReminderText: "Prepare E♭ crook",
    }),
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

/** The score after "New instrument" picked `instrumentId` for bar 2. */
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
  return JSON.stringify({ parts: score.parts.map((part) => part.id), performers: score.performers }, null, 2);
}

type Dialog = "instrument" | "tuning" | null;

/** Leaves room above the summary for the open submenu. */
const SAVED_STYLE = { marginTop: 240 } as const;

/**
 * The "Switch instrument" submenu for bar 2 of the first player, shown open:
 * the player's instruments (the one playing there checked), then "New
 * instrument", "New tuning", and "Remove instrument change" when bar 2 has one.
 */
function BarChangeStory({ initialScore, initialDialog = null }: { initialScore: Score; initialDialog?: Dialog }) {
  const [store] = useState(() => {
    const document = createDocumentStore();
    document.setState({ score: structuredClone(initialScore), workingScore: structuredClone(initialScore) });
    return document;
  });
  const [score, setScore] = useState(() => store.getState().score!);
  const [dialog, setDialog] = useState<Dialog>(initialDialog);
  const save = (next: Score) => {
    store.setState({ score: next, workingScore: next });
    setScore(next);
  };
  const apply = (result: { score: Score; error?: string } | null) => {
    if (result && !result.error) save(result.score);
  };
  const submenu = instrumentChangeMenuItem(
    {
      onSwitchBarInstrument: (partIndex) => apply(switchSelectedBarInstrument(score, SELECTION, partIndex)),
      onAddBarInstrument: () => setDialog("instrument"),
      onAddBarTuning: () => setDialog("tuning"),
      onRemoveBarInstrumentChange: () => apply(removeSelectedBarInstrumentChange(score, SELECTION)),
    },
    { instrumentChange: instrumentChangeMenuState(score, SELECTION) },
  );
  return (
    <TooltipPrimitives.Provider>
      <ContextMenu state={{ x: 16, y: 16, items: submenu.children ?? [] }} onClose={() => {}} />
      {dialog && (
        <BarInstrumentDialogHost
          kind={dialog}
          open
          store={store}
          selection={SELECTION}
          onClose={() => setDialog(null)}
          updateScore={save}
        />
      )}
      <pre aria-label="Saved performer" style={SAVED_STYLE}>
        {savedSummary(score)}
      </pre>
    </TooltipPrimitives.Provider>
  );
}

const meta: Meta = { title: "App/Notation/Bar Instrument Changes", component: BarChangeStory };
export default meta;

/** Pick the piccolo from the player's instruments to switch at bar 2; Flute is checked as playing there. */
export const PickExistingInstrument: StoryObj = { render: () => <BarChangeStory initialScore={FLUTE_PICCOLO} /> };

/** "New instrument" opens the full instrument picker; the choice joins the player and plays from bar 2. */
export const AddInstrumentPicker: StoryObj = {
  render: () => <BarChangeStory initialScore={FLUTE_PICCOLO} initialDialog="instrument" />,
};

/**
 * After "New instrument" chose alto flute: it joined the player's instruments
 * and plays from bar 2, so the submenu lists three and offers to remove the change.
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

/** "New tuning" adds another crook of the playing horn as its own part and switches to it. */
export const AddHornCrook: StoryObj = {
  render: () => <BarChangeStory initialScore={HORN_CROOK} initialDialog="tuning" />,
};
