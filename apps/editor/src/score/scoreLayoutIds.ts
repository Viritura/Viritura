import type { ScoreDefinition } from "@viritura/core";

export function scoreLayoutIds(score: ScoreDefinition): string[] {
  return [
    ...(score.layout ? [score.layout] : []),
    ...(score.pages ?? []).flatMap((page) => [
      ...(page.layout ? [page.layout] : []),
      ...page.systems.flatMap((system) => (system.layout ? [system.layout] : [])),
    ]),
  ];
}
