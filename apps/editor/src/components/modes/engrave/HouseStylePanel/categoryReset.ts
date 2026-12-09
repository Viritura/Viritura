import type { Score, TextStyles } from "@viritura/core";
import { setHouseInstrumentNameDisplay } from "../../../parts/instrumentNameDisplay";
import {
  customPageFields,
  PAGE_FIELDS,
  readPageLayer,
  resetField,
  scopeName,
  writePageLayer,
  type ProfileScope,
} from "../../../../engraveStyle";
import { isOverridden, ROLE_ORDER } from "./TextStylesPanel/textStyleModel";

export type HouseStyleCategory =
  | "page"
  | "time-signatures"
  | "chord-symbols"
  | "text-styles"
  | "page-turns"
  | "instrument-changes"
  | "instrument-labels"
  | "bar-numbers";

interface CategoryReset {
  /** The category stores at least one value that differs from Viritura's defaults. */
  isCustom: (score: Score, profile: ProfileScope) => boolean;
  reset: (score: Score, profile: ProfileScope) => Score;
  /** What a reset affects, for the confirmation message. */
  target: (score: Score, profile: ProfileScope) => string;
}

function withTextStyles(score: Score, keep: (role: string) => boolean): Score {
  const entries = Object.entries(score.textStyles ?? {}).filter(([role]) => keep(role));
  return { ...score, textStyles: entries.length ? (Object.fromEntries(entries) as TextStyles) : undefined };
}

const PROJECT = () => "this project";
const PROFILE = (score: Score, profile: ProfileScope) =>
  `the ${scopeName(score, profile)} profile. Layouts keep their own custom settings`;

const PAGE_LAYOUT_FIELDS = PAGE_FIELDS.filter((field) => field.id !== "pageTurns");

const RESETS: Record<HouseStyleCategory, CategoryReset> = {
  page: {
    isCustom: (score, profile) => customPageFields(score, profile).some((field) => field.id !== "pageTurns"),
    reset: (score, profile) =>
      PAGE_LAYOUT_FIELDS.reduce((current, field) => resetField(current, profile, field), score),
    target: PROFILE,
  },
  "bar-numbers": {
    isCustom: (score) => score.barNumbers !== undefined || score.textStyles?.barNumber !== undefined,
    reset: (score) => withTextStyles({ ...score, barNumbers: undefined }, (role) => role !== "barNumber"),
    target: PROJECT,
  },
  "instrument-changes": {
    isCustom: (score) => Object.values(score.instrumentChangeStyle ?? {}).some((value) => value === false),
    reset: (score) => ({ ...score, instrumentChangeStyle: undefined }),
    target: PROJECT,
  },
  "instrument-labels": {
    isCustom: (score, profile) => score.instrumentNameDisplayDefaults?.[profile.role] !== undefined,
    reset: (score, profile) => setHouseInstrumentNameDisplay(score, profile.role, undefined),
    target: (_score, profile) =>
      `all ${profile.role === "part" ? "parts" : "scores"}. Layouts keep their own custom settings`,
  },
  "chord-symbols": {
    isCustom: (score) => score.chordSymbolStyle !== undefined,
    reset: (score) => ({ ...score, chordSymbolStyle: undefined }),
    target: PROJECT,
  },
  "time-signatures": {
    isCustom: (score) => score.timeSignatures !== undefined,
    reset: (score) => ({ ...score, timeSignatures: undefined }),
    target: PROJECT,
  },
  "page-turns": {
    isCustom: (score, profile) => readPageLayer(score, profile)?.pageTurns !== undefined,
    reset: (score, profile) => {
      const layer = readPageLayer(score, profile);
      if (!layer?.pageTurns) return score;
      const { pageTurns: _removed, ...rest } = layer;
      return writePageLayer(score, profile, rest);
    },
    target: PROFILE,
  },
  "text-styles": {
    isCustom: (score) => ROLE_ORDER.some((role) => isOverridden(role, score.textStyles)),
    // Bar number typography belongs to the Bar Numbers category.
    reset: (score) => withTextStyles(score, (role) => !ROLE_ORDER.includes(role)),
    target: PROJECT,
  },
};

export function categoryReset(category: HouseStyleCategory): CategoryReset {
  return RESETS[category];
}
