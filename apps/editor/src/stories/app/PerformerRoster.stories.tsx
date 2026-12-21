/**
 * Storybook stories for players who play several instruments (MNX performers).
 *
 * The Performers tab lists each player on one line with the instruments they
 * hold as secondary text, including single-instrument players. Clicking a
 * player opens its page, and an instrument opens the instrument page. The
 * Scores tab
 * shows a doubling as one staff whose sources belong to one player, and part
 * scores for such a player carry every instrument on the shared staff.
 *
 * Every story runs against a real document store with the app's score-list
 * actions, so adding or removing an instrument for a player edits the
 * performer exactly as the editor does.
 */
import { useEffect, useState, type CSSProperties } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { parseMnx } from "@viritura/format";
import { Button } from "@viritura/ui";
import type { Performer, Score } from "@viritura/core";
import { SetupPanel } from "../../components/modes/setup/SetupPanel";
import { PartListPanel } from "../../components/PartListPanel";
import {
  DocumentProvider,
  useDocumentActions,
  useDocumentStore,
  useDocumentStoreApi,
} from "../../store/DocumentContext";
import { buildBlankScore, DEFAULT_NEW_SCORE_SETTINGS } from "../../score/ScoreBuilder";
import { createPlayer } from "../../score/InstrumentCatalog";
import { addDoublingInstrument } from "../../score/instrumentMutations";
import { useScoreListActions } from "../../app/useScoreListActions";
import { buildPerformerRows } from "../../components/parts/performers/performerRows";
import { PerformerPage } from "../../components/parts/performers/PerformerPage";
import { InstrumentPage } from "../../components/parts/performers/InstrumentPage";
import { PageHeader } from "../../components/parts/performers/PageHeader";
import { renamePerformer, setPerformerChangeLabels } from "../../score/performerRoster";

const FRAME_STYLE: CSSProperties = {
  width: 360,
  height: 640,
  display: "flex",
  flexDirection: "column",
  background: "var(--surface)",
  borderRadius: 12,
  overflow: "hidden",
  boxShadow: "var(--elevation-1)",
};

type Ensemble = "doubling" | "horn" | "percussion" | "plain";

const PLAYERS: Record<Ensemble, string[]> = {
  doubling: ["wind.flutes.flute", "wind.flutes.flute", "wind.reed.oboe"],
  horn: ["brass.french-horn", "brass.trumpet.bflat"],
  percussion: ["drum.snare-drum", "drum.bass-drum", "pitched-percussion.glockenspiel"],
  plain: ["wind.flutes.flute", "wind.reed.oboe", "wind.reed.clarinet.bflat"],
};

function blankScore(ensemble: Ensemble): Score {
  const json = buildBlankScore({
    ...DEFAULT_NEW_SCORE_SETTINGS,
    title: "Players Demo",
    players: PLAYERS[ensemble].map((id) => createPlayer(id)),
    measureCount: 24,
  });
  return parseMnx(JSON.parse(json));
}

/** A switching player's instrument changes at the given 1-based bars. */
function changesAt(score: Score, bars: readonly [number, string][]): Performer["instrumentChanges"] {
  return bars.map(([bar, part]) => ({
    location: { measure: score.global.measures[bar - 1]!.id!, position: { fraction: [0, 1] } },
    part,
  }));
}

/** Add a doubling to `hostIndex` and describe the resulting player. */
function withDoubling(
  score: Score,
  hostIndex: number,
  instrumentId: string,
  describe: (host: string, added: string) => Partial<Performer>,
): Score {
  const host = score.parts[hostIndex]!.id!;
  const result = addDoublingInstrument(score, host, instrumentId);
  if (!result) return score;
  const added = result.part.id!;
  return {
    ...result.score,
    performers: result.score.performers?.map((performer) =>
      performer.parts.includes(host) ? { ...performer, ...describe(host, added) } : performer,
    ),
  };
}

function seedScore(ensemble: Ensemble): Score {
  const score = blankScore(ensemble);
  switch (ensemble) {
    case "doubling": {
      score.parts[1] = { ...score.parts[1]!, name: "Flute 2", shortName: "Fl. 2" };
      return withDoubling(score, 1, "wind.flutes.flute.piccolo", (host, added) => ({
        instrumentChanges: changesAt(score, [
          [1, host],
          [9, added],
          [17, host],
        ]),
      }));
    }
    case "horn": {
      const horn = withDoubling(score, 0, "brass.french-horn", (host, added) => ({
        name: "Horn",
        shortName: "Hn.",
        instrumentChanges: changesAt(score, [
          [1, host],
          [13, added],
        ]),
      }));
      horn.parts[1] = {
        ...horn.parts[1]!,
        name: "Horn in E\u266d",
        shortName: "Hn. (E\u266d)",
        transposition: { interval: { halfSteps: -9, staffDistance: -5 } },
      };
      return horn;
    }
    case "percussion":
      return {
        ...score,
        performers: [{ name: "Percussion 1", shortName: "Perc. 1", parts: [score.parts[0]!.id!, score.parts[1]!.id!] }],
      };
    case "plain":
      return score;
  }
}

function PlayersHarness({
  ensemble,
  view,
  resizable,
}: {
  readonly ensemble: Ensemble;
  readonly view: "setup" | "scores";
  readonly resizable?: boolean;
}) {
  const { loadScore } = useDocumentActions();
  const store = useDocumentStoreApi();
  const score = useDocumentStore((s) => s.score);
  const updateScore = useDocumentStore((s) => s.updateScore);
  const [selectedScoreIndex, setSelectedScoreIndex] = useState(0);
  const [wide, setWide] = useState(true);
  const [, setExpandedCondensingStaves] = useState<Set<string>>(new Set());
  const actions = useScoreListActions({
    store,
    updateScore,
    selectedScoreIndex,
    setSelectedScoreIndex,
    setExpandedCondensingStaves,
  });

  useEffect(() => loadScore(seedScore(ensemble)), [ensemble, loadScore]);

  const props = {
    scoreDefinitions: score?.scores ?? [],
    selectedScoreIndex,
    onSelectScore: setSelectedScoreIndex,
    onAddInstrument: actions.handleAddInstrument,
    onRemoveInstrument: actions.handleRemoveInstrument,
    onReorderInstrument: actions.handleReorderInstrument,
    onPartUpdate: actions.handlePartUpdate,
    onAddDoubling: actions.handleAddDoubling,
    onRemoveDoubling: actions.handleRemoveDoubling,
    onAddScore: actions.handleAddScore,
    onDeleteScore: actions.handleDeleteScore,
    onRenameScore: actions.handleRenameScore,
  };

  return (
    <div>
      {resizable && (
        <Button size="sm" onClick={() => setWide(!wide)}>
          {wide ? "Narrow Setup panel" : "Widen Setup panel"}
        </Button>
      )}
      <div style={resizable && wide ? { ...FRAME_STYLE, width: 500 } : FRAME_STYLE}>
        {view === "setup" ? (
          <SetupPanel {...props} onAddEnsemble={actions.handleAddEnsemble} />
        ) : (
          <PartListPanel {...props} />
        )}
      </div>
    </div>
  );
}

function PlayersStory({
  ensemble,
  view = "setup",
  resizable,
}: {
  readonly ensemble: Ensemble;
  readonly view?: "setup" | "scores";
  readonly resizable?: boolean;
}) {
  return (
    <DocumentProvider>
      <PlayersHarness ensemble={ensemble} view={view} resizable={resizable} />
    </DocumentProvider>
  );
}

const meta: Meta<typeof PlayersStory> = {
  title: "App/Setup Mode/Performers",
  component: PlayersStory,
  parameters: { layout: "centered" },
};

export default meta;
type Story = StoryObj<typeof PlayersStory>;

/** Flute 2 doubles piccolo: one player line listing both instruments. Click it to open the performer page. */
export const DoublingPlayer: Story = {
  render: () => <PlayersStory ensemble="doubling" />,
};

export const ResponsiveRoster: Story = {
  render: () => <PlayersStory ensemble="doubling" resizable />,
};

/** A horn player changing crook: two horn parts with different transpositions under a "Horn" player. */
export const HornCrookChange: Story = {
  render: () => <PlayersStory ensemble="horn" />,
};

/** A percussionist playing snare and bass drum at once, each on its own staff. */
export const MultiPercussionPlayer: Story = {
  render: () => <PlayersStory ensemble="percussion" />,
};

/** Single-instrument players are rows too, and open the same performer page. */
export const SingleInstrumentPlayers: Story = {
  render: () => <PlayersStory ensemble="plain" />,
};

/**
 * The Scores tab for a doubling: Flute 2 and Piccolo share one staff marked
 * "doubling". Use the staff menu to add or remove an instrument for the player,
 * or add a part score for the player to see both instruments on one staff.
 */
export const ScoresTabDoubling: Story = {
  render: () => <PlayersStory ensemble="doubling" view="scores" />,
};

/** One drill-in page of the Performers tab, for the player holding `partId`. */
function PageHarness({
  ensemble,
  partId,
  page,
}: {
  readonly ensemble: Ensemble;
  readonly partId: (score: Score) => string;
  readonly page: "performer" | "instrument";
}) {
  const { loadScore } = useDocumentActions();
  const store = useDocumentStoreApi();
  const score = useDocumentStore((s) => s.score);
  const updateScore = useDocumentStore((s) => s.updateScore);
  const [selectedScoreIndex, setSelectedScoreIndex] = useState(0);
  const [, setExpandedCondensingStaves] = useState<Set<string>>(new Set());
  const actions = useScoreListActions({
    store,
    updateScore,
    selectedScoreIndex,
    setSelectedScoreIndex,
    setExpandedCondensingStaves,
  });
  useEffect(() => loadScore(seedScore(ensemble)), [ensemble, loadScore]);
  if (!score) return null;
  const id = partId(score);
  const row = buildPerformerRows(score).find((candidate) => candidate.partIds.includes(id));
  const part = score.parts.find((candidate) => candidate.id === id);
  if (!row || !part) return null;
  const performerIndex = row.performerIndex;
  return (
    <div style={FRAME_STYLE}>
      <PageHeader title={page === "performer" ? row.name : part.name} backLabel="Back" onBack={() => {}} />
      {page === "performer" ? (
        <PerformerPage
          row={row}
          score={score}
          houseStyle={score.instrumentChangeStyle}
          instrumentName={(instrument) => instrument.name}
          onRename={
            performerIndex === undefined
              ? undefined
              : (updates) => updateScore(renamePerformer(score, performerIndex, updates))
          }
          onSetChangeLabels={
            performerIndex === undefined
              ? undefined
              : (updates) => updateScore(setPerformerChangeLabels(score, performerIndex, updates))
          }
          onOpenInstrument={() => {}}
          onOpenInstrumentMenu={() => undefined}
          onAddInstrument={() => {}}
        />
      ) : (
        <InstrumentPage
          part={part}
          switches={row.switches}
          kitRows={null}
          onUpdate={actions.handlePartUpdate}
          onChangeInstrument={() => {}}
        />
      )}
    </div>
  );
}

function PageStory(props: Parameters<typeof PageHarness>[0]) {
  return (
    <DocumentProvider>
      <PageHarness {...props} />
    </DocumentProvider>
  );
}

/** The Flute 2 / Piccolo performer page: names, instruments with transposition summaries, change labels. */
export const DoublingPerformerPage: Story = {
  render: () => <PageStory ensemble="doubling" page="performer" partId={(score) => score.parts[1]!.id!} />,
};

/** The Piccolo instrument page: type, names, "Transposition and tuning" (click Edit) and "More". */
export const PiccoloInstrumentPage: Story = {
  render: () => <PageStory ensemble="doubling" page="instrument" partId={(score) => score.parts.at(-1)!.id!} />,
};

/** A percussionist who plays snare and bass drum together: a read-only note replaces change labels. */
export const PercussionPerformerPage: Story = {
  render: () => <PageStory ensemble="percussion" page="performer" partId={(score) => score.parts[0]!.id!} />,
};

/** A single-instrument player's page: the name comes from the instrument. */
export const SingleInstrumentPerformerPage: Story = {
  render: () => <PageStory ensemble="plain" page="performer" partId={(score) => score.parts[1]!.id!} />,
};
