import { useEffect } from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_PART_PAGE_SETUP, resolveScorePageSetup, type Score } from "@viritura/core";
import { parseMnx, serializeMnx } from "@viritura/format";
import { TooltipPrimitives } from "@viritura/ui";
import { DocumentProvider, useDocumentStore, useDocumentStoreApi } from "../../../../../store/DocumentContext";
import type { DocumentStore } from "../../../../../store/documentStore";
import { LayoutStylePanel } from "../../StyleEditor";

const SCORE: Score = {
  mnx: { version: 1 },
  global: { measures: [{}] },
  parts: [{ id: "p", name: "Flute", measures: [{ sequences: [] }] }],
  scores: [
    { name: "Full score", pageSetupRole: "score" },
    { name: "Flute 1", pageSetupRole: "part" },
    { name: "Flute 2", pageSetupRole: "part" },
  ],
  pageSetupDefaults: {
    part: {
      ...DEFAULT_PART_PAGE_SETUP,
      width: 215.9,
      height: 279.4,
      margins: { top: 12.7, right: 12.7, bottom: 12.7, left: 12.7 },
      pageTurns: { enabled: true, preset: "professional" },
    },
  },
};

function Harness({
  score,
  scoreIndex,
  onStore,
}: {
  score: Score;
  scoreIndex: number;
  onStore: (store: DocumentStore) => void;
}) {
  const store = useDocumentStoreApi();
  const current = useDocumentStore((state) => state.workingScore ?? state.score);
  useEffect(() => {
    store.getState().loadScore(score);
    onStore(store);
  }, [score, store, onStore]);
  return current ? <LayoutStylePanel score={current} scoreIndex={scoreIndex} systems={null} /> : null;
}

function renderLayout(score = SCORE, scoreIndex = 1) {
  let store: DocumentStore;
  const onStore = (value: DocumentStore) => {
    store = value;
  };
  const ui = (index: number) => (
    <TooltipPrimitives.Provider>
      <DocumentProvider>
        <Harness score={score} scoreIndex={index} onStore={onStore} />
      </DocumentProvider>
    </TooltipPrimitives.Provider>
  );
  const result = render(ui(scoreIndex));
  return {
    getScore: () => store.getState().workingScore!,
    switchPart: (index: number) => result.rerender(ui(index)),
  };
}

afterEach(cleanup);

describe("layout title-page policy", () => {
  it("persists each policy only for the selected part without geometry or break overrides", async () => {
    const user = userEvent.setup();
    const { getScore, switchPart } = renderLayout();
    await user.click(await screen.findByRole("button", { name: "Page turns", exact: true }));
    const control = screen.getByRole("combobox", { name: "Title page", exact: true });
    for (const [label, policy] of [
      ["Never", "never"],
      ["Auto — use when the turn plan wins", "auto"],
      ["Always", "always"],
    ]) {
      await user.click(control);
      expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
        "Auto — use when the turn plan wins",
        "Always",
        "Never",
      ]);
      await user.click(screen.getByRole("option", { name: label }));
      const current = getScore();
      expect(current.scores?.[1]?.pageSetup).toEqual({ pageTurns: { enabled: true, titlePage: policy } });
      expect(current.scores?.[1]?.layoutBreaks).toBeUndefined();
      expect(current.scores?.[2]?.pageSetup).toBeUndefined();
      expect(current.pageSetupDefaults).toEqual(SCORE.pageSetupDefaults);
      const reopened = parseMnx(serializeMnx(current));
      expect(resolveScorePageSetup(reopened, 1)).toEqual({
        ...SCORE.pageSetupDefaults!.part,
        pageTurns: { ...SCORE.pageSetupDefaults!.part!.pageTurns, titlePage: policy },
      });
    }
    act(() => switchPart(2));
    expect(await screen.findByRole("combobox", { name: "Title page", exact: true })).toHaveProperty(
      "textContent",
      "Auto — use when the turn plan wins",
    );
    act(() => switchPart(1));
    expect(await screen.findByRole("combobox", { name: "Title page", exact: true })).toHaveProperty(
      "textContent",
      "Always",
    );
  });

  it("selects automatic without clearing other settings, breaks, or inheriting a forced profile policy", async () => {
    const user = userEvent.setup();
    const custom: Score = {
      ...SCORE,
      pageSetupDefaults: {
        part: { ...SCORE.pageSetupDefaults!.part!, pageTurns: { enabled: true, titlePage: "always" } },
      },
      scores: SCORE.scores?.map((definition, index) =>
        index === 1
          ? {
              ...definition,
              pageSetup: { width: 250, pageTurns: { enabled: true, titlePage: "never", comfortableSecs: 8 } },
              layoutBreaks: [{ measure: "m1", kind: "system" }],
            }
          : definition,
      ),
    };
    const { getScore } = renderLayout(custom);
    await user.click(await screen.findByRole("button", { name: "Page turns", exact: true }));
    await user.click(screen.getByRole("combobox", { name: "Title page", exact: true }));
    await user.click(screen.getByRole("option", { name: "Auto — use when the turn plan wins" }));
    expect(getScore().scores?.[1]?.pageSetup).toEqual({
      width: 250,
      pageTurns: { enabled: true, titlePage: "auto", comfortableSecs: 8 },
    });
    expect(getScore().scores?.[1]?.layoutBreaks).toEqual([{ measure: "m1", kind: "system" }]);
    expect(resolveScorePageSetup(getScore(), 1).pageTurns).toMatchObject({
      titlePage: "auto",
      comfortableSecs: 8,
    });
  });

  it("can configure the policy without enabling page-turn optimization", async () => {
    const user = userEvent.setup();
    const score: Score = {
      ...SCORE,
      pageSetupDefaults: {
        part: { ...SCORE.pageSetupDefaults!.part!, pageTurns: { enabled: false } },
      },
    };
    const { getScore } = renderLayout(score);
    await user.click(await screen.findByRole("button", { name: "Page turns", exact: true }));
    await user.click(screen.getByRole("combobox", { name: "Title page", exact: true }));
    await user.click(screen.getByRole("option", { name: "Always" }));
    expect(getScore().scores?.[1]?.pageSetup?.pageTurns).toEqual({ enabled: false, titlePage: "always" });
  });

  it("persists automatic binding over a forced profile binding", async () => {
    const user = userEvent.setup();
    const score: Score = {
      ...SCORE,
      pageSetupDefaults: {
        part: { pageTurns: { enabled: true, firstPageRecto: false } },
      },
    };
    const { getScore } = renderLayout(score);
    await user.click(await screen.findByRole("button", { name: "Page turns", exact: true }));
    await user.click(screen.getByRole("combobox", { name: "First-page binding" }));
    await user.click(screen.getByRole("option", { name: "Standard binding (auto)" }));
    expect(getScore().scores?.[1]?.pageSetup?.pageTurns).toEqual({ enabled: true, firstPageRecto: null });
    const reopened = parseMnx(serializeMnx(getScore()));
    expect(resolveScorePageSetup(reopened, 1).pageTurns?.firstPageRecto).toBeNull();
    expect(resolveScorePageSetup(reopened, 2).pageTurns?.firstPageRecto).toBe(false);
  });
});
