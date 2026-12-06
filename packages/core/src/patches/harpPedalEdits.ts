import type { Draft } from "immer";
import type { HarpPedalSetting } from "../model/harp";
import { HARP_PEDAL_LETTERS } from "../model/harp";
import { isHarpInstrumentAt } from "../model/harp/pedalState";
import type { Score } from "../model/score";
import { PatchTargetMissing, resolvePartMeasure } from "./locate";
import type { RemoveHarpPedalSettingPatch, SetHarpPedalSettingPatch } from "./types";

type Fraction = HarpPedalSetting["position"]["fraction"];

function assertMeasureFraction(fraction: Fraction, kind: string): void {
  const [numerator, denominator] = fraction;
  if (
    !Number.isSafeInteger(numerator) ||
    !Number.isSafeInteger(denominator) ||
    numerator < 0 ||
    denominator <= 0 ||
    numerator >= denominator
  ) {
    throw new PatchTargetMissing(`${kind}: position fraction must be an integer fraction in [0, 1)`);
  }
}

function sameFraction(left: Fraction, right: Fraction): boolean {
  return left[0] * right[1] === right[0] * left[1];
}

function compareFractions(left: Fraction, right: Fraction): number {
  return left[0] * right[1] - right[0] * left[1];
}

/** Copy the patch-owned setting so the draft never aliases (and freezes) caller data. */
function copySetting(setting: HarpPedalSetting): HarpPedalSetting {
  return {
    ...setting,
    position: { fraction: [setting.position.fraction[0], setting.position.fraction[1]] },
    tuning: { ...setting.tuning },
    ...(setting.manualOffset ? { manualOffset: [setting.manualOffset[0], setting.manualOffset[1]] } : {}),
  };
}

export function applySetHarpPedalSetting(draft: Draft<Score>, p: SetHarpPedalSettingPatch): void {
  const { setting } = p;
  const score = draft as Score;
  const measure = resolvePartMeasure(score, p.measurePath);
  const part = score.parts.find((candidate) => candidate.id === p.measurePath.partId)!;
  if (!setting.id) throw new PatchTargetMissing("setHarpPedalSetting: setting id must be non-empty");
  assertMeasureFraction(setting.position.fraction, "setHarpPedalSetting");
  for (const letter of HARP_PEDAL_LETTERS) {
    const alter = setting.tuning[letter] as number;
    if (alter !== -1 && alter !== 0 && alter !== 1) {
      throw new PatchTargetMissing(`setHarpPedalSetting: tuning.${letter} must be -1, 0, or 1`);
    }
  }
  if (setting.staff !== undefined && (!Number.isInteger(setting.staff) || setting.staff < 1)) {
    throw new PatchTargetMissing("setHarpPedalSetting: staff must be a positive integer");
  }
  if (setting.staff !== undefined && setting.staff > (part.staves ?? 1)) {
    throw new PatchTargetMissing(`setHarpPedalSetting: part "${part.id ?? ""}" has no staff ${setting.staff}`);
  }
  if (!isHarpInstrumentAt(part, p.measurePath.measureIndex, setting.position.fraction)) {
    throw new PatchTargetMissing(
      `setHarpPedalSetting: part "${part.id ?? ""}" is not a harp at measure ${p.measurePath.measureIndex}`,
    );
  }
  const elsewhere = score.parts.some((candidatePart) =>
    candidatePart.measures.some(
      (candidate) =>
        candidate !== measure && (candidate.harpPedals ?? []).some((existing) => existing.id === setting.id),
    ),
  );
  if (elsewhere) {
    throw new PatchTargetMissing(`setHarpPedalSetting: id "${setting.id}" belongs to another harp setting`);
  }
  const remaining = (measure.harpPedals ?? []).filter(
    (existing) => existing.id !== setting.id && !sameFraction(existing.position.fraction, setting.position.fraction),
  );
  measure.harpPedals = [...remaining, copySetting(setting)].sort((left, right) =>
    compareFractions(left.position.fraction, right.position.fraction),
  );
}

export function applyRemoveHarpPedalSetting(draft: Draft<Score>, p: RemoveHarpPedalSettingPatch): void {
  const measure = resolvePartMeasure(draft as Score, p.measurePath);
  assertMeasureFraction(p.position.fraction, "removeHarpPedalSetting");
  const settings = measure.harpPedals ?? [];
  const remaining = settings.filter((existing) => !sameFraction(existing.position.fraction, p.position.fraction));
  if (remaining.length === settings.length) {
    throw new PatchTargetMissing(
      `removeHarpPedalSetting: no harp setting at ${p.position.fraction.join("/")} in measure ${p.measurePath.measureIndex}`,
    );
  }
  if (remaining.length === 0) delete measure.harpPedals;
  else measure.harpPedals = remaining;
}
