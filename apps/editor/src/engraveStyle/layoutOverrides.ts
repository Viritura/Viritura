import { effectiveInstrumentNameDisplay, type Score } from "@viritura/core";
import { resetScoreInstrumentNameDisplay } from "../components/parts/instrumentNameDisplay";
import { produce } from "../score/scoreClone";
import { customPageFields } from "./pageFields";

export interface LayoutOverrideSummary {
  /** Page fields set on the layout itself. */
  page: string[];
  /** Bar number settings set on the layout itself. */
  barNumbers: number;
  instrumentLabels: number;
  total: number;
}

/** What a layout sets for itself instead of inheriting from its profile and the house style. */
export function layoutOverrides(score: Score, index: number): LayoutOverrideSummary {
  const page = customPageFields(score, { kind: "layout", index }).map((field) => field.label);
  const stored = score.scores?.[index]?.barNumbers;
  const barNumbers = stored
    ? Object.entries(stored).filter(([key, value]) => key !== "style" && value !== undefined).length +
      Object.values(stored.style ?? {}).filter((value) => value !== undefined).length
    : 0;
  const instrumentLabels = effectiveInstrumentNameDisplay(score, index).source === "house" ? 0 : 1;
  return { page, barNumbers, instrumentLabels, total: page.length + barNumbers + instrumentLabels };
}

/** Return a layout to its profile and house style values. Manual breaks are not affected. */
export function clearLayoutOverrides(score: Score, index: number): Score {
  const next = layoutOverrides(score, index).instrumentLabels ? resetScoreInstrumentNameDisplay(score, index) : score;
  return produce(next, (draft) => {
    const view = draft.scores?.[index];
    if (!view) return;
    delete view.pageSetup;
    delete view.barNumbers;
  });
}
