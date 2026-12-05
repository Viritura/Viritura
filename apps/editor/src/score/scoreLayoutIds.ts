import type { ScoreDefinition } from "@viritura/core";

export function scoreLayoutIds(score: ScoreDefinition): string[] {
  return [
    ...(score.layout ? [score.layout] : []),
    ...(score.pages ?? []).flatMap((page) =>
      page.systems.flatMap((system) => [
        ...(system.layout ? [system.layout] : []),
        ...(system.layoutChanges ?? []).map((change) => change.layout),
      ]),
    ),
  ];
}
