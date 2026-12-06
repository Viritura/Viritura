import type { Score } from "@viritura/core";
import type { ScoreInfo } from "@viritura/renderer";

/**
 * Layout routing metadata derived from the already-parsed document model.
 * Mirrors the engine's `get_score_info` so routing a layout never needs a
 * second worker parse of the full MNX document.
 */
export function scoreInfoFromScore(score: Score): ScoreInfo {
  const scores = score.scores ?? [];
  return {
    partCount: score.parts.length,
    partNames: score.parts.map((part) => part.name),
    partIds: score.parts.map((part, index) => (part.id ? part.id : `#${index}`)),
    measureCount: score.global.measures.length,
    layoutCount: score.layouts?.length ?? 0,
    scoreCount: scores.length,
    scoreNames: scores.map((definition) => definition.name ?? ""),
  };
}
