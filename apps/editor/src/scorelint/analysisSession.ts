import type { Score } from "@viritura/core";
import { serializeMnx } from "@viritura/format";
import type { AnalysisRequest, AnalysisResponse } from "./protocol";
import type { Report } from "./report";

export type AnalysisState =
  | { kind: "idle" }
  | { kind: "pending" }
  | { kind: "error"; message: string }
  | { kind: "report"; revision: number; report: Report; wire: unknown };

export interface LiveSnapshot {
  score: Score | null;
  documentGeneration: number;
}

interface PendingSnapshot {
  revision: number;
  wire: unknown;
}

type AnalysisWorker = Pick<Worker, "onmessage" | "onerror" | "postMessage" | "terminate">;

export function createAnalysisSession(
  publish: (snapshot: LiveSnapshot, state: AnalysisState) => void,
  makeWorker: () => AnalysisWorker = () =>
    new Worker(new URL("./analysisWorker.ts", import.meta.url), { type: "module" }),
) {
  let revision = 0;
  let active: LiveSnapshot | undefined;
  let pending: PendingSnapshot | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let worker: AnalysisWorker | undefined;

  function getWorker(): AnalysisWorker {
    if (worker) return worker;
    const instance = makeWorker();
    worker = instance;
    instance.onmessage = ({ data }: MessageEvent<AnalysisResponse>) => {
      if (worker !== instance || !active || pending?.revision !== data.revision) return;
      const { wire } = pending;
      pending = undefined;
      publish(active, data.kind === "error" ? data : { ...data, wire });
    };
    instance.onerror = (event) => {
      if (worker !== instance) return;
      instance.terminate();
      worker = undefined;
      if (!active || !pending) return;
      pending = undefined;
      publish(active, { kind: "error", message: event.message || "The Scorelint worker stopped." });
    };
    return instance;
  }

  function analyze(snapshot: LiveSnapshot, score: Score, requestRevision: number): void {
    try {
      const wire = serializeMnx(score);
      const request: AnalysisRequest = { revision: requestRevision, source: JSON.stringify(wire) };
      pending = { revision: requestRevision, wire };
      getWorker().postMessage(request);
    } catch (error) {
      pending = undefined;
      publish(snapshot, {
        kind: "error",
        message: error instanceof Error ? error.message : "Could not prepare the score for analysis.",
      });
    }
  }

  return {
    update(snapshot: LiveSnapshot) {
      if (active && snapshot.score === active.score && snapshot.documentGeneration === active.documentGeneration)
        return;
      active = snapshot;
      pending = undefined;
      clearTimeout(timer);
      const requestRevision = ++revision;
      const { score } = snapshot;
      publish(snapshot, { kind: score ? "pending" : "idle" });
      if (score) timer = setTimeout(() => analyze(snapshot, score, requestRevision), 450);
    },
    dispose() {
      clearTimeout(timer);
      pending = undefined;
      active = undefined;
      worker?.terminate();
      worker = undefined;
    },
  };
}
