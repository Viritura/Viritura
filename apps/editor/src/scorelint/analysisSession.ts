import type { Score } from "@viritura/core";
import { serializeMnx } from "@viritura/format";
import type { AnalysisRequest, AnalysisResponse } from "./protocol";
import type { ProposalSet } from "./proposals";
import type { Report } from "./report";
import type { RuleInfo } from "./ruleCatalog";

export type ProposalState =
  | { kind: "pending" }
  | { kind: "unavailable" }
  | { kind: "error"; message: string }
  | { kind: "ready"; set: ProposalSet };

export type AnalysisState =
  | { kind: "idle" }
  | { kind: "pending" }
  | { kind: "error"; message: string }
  | { kind: "report"; revision: number; report: Report; rules?: RuleInfo[]; wire: unknown; proposals: ProposalState };

export interface LiveSnapshot {
  score: Score | null;
  documentGeneration: number;
  configJson: string;
}

interface PendingSnapshot {
  revision: number;
  wire: unknown;
  source: string;
}

type AnalysisWorker = Pick<Worker, "onmessage" | "onerror" | "postMessage" | "terminate">;

interface WorkerSlot {
  instance?: AnalysisWorker;
  busy?: number;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

/**
 * Runs Scorelint on debounced live snapshots. Findings come from one worker;
 * fix proposals, which take much longer on large scores, come from a second
 * worker started only once that revision's report is in, so a slow proposal
 * run never delays the findings for the next edit. An obsolete proposal run
 * is terminated rather than awaited.
 */
export function createAnalysisSession(
  publish: (snapshot: LiveSnapshot, state: AnalysisState) => void,
  makeWorker: () => AnalysisWorker = () =>
    new Worker(new URL("./analysisWorker.ts", import.meta.url), { type: "module" }),
) {
  let revision = 0;
  let active: LiveSnapshot | undefined;
  let pending: PendingSnapshot | undefined;
  let current: Extract<AnalysisState, { kind: "report" }> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const lint: WorkerSlot = {};
  const fixes: WorkerSlot = {};

  function stop(slot: WorkerSlot): void {
    slot.instance?.terminate();
    slot.instance = undefined;
    slot.busy = undefined;
  }

  function post(slot: WorkerSlot, request: AnalysisRequest): void {
    if (!slot.instance) {
      const instance = makeWorker();
      slot.instance = instance;
      instance.onmessage = ({ data }: MessageEvent<AnalysisResponse>) => {
        if (slot.instance !== instance || slot.busy !== data.revision) return;
        slot.busy = undefined;
        receive(data);
      };
      instance.onerror = (event) => {
        if (slot.instance !== instance) return;
        const failed = slot.busy;
        stop(slot);
        if (failed !== undefined) {
          receive({ revision: failed, kind: "error", message: event.message || "The Scorelint worker stopped." });
        }
      };
    }
    slot.busy = request.revision;
    slot.instance.postMessage(request);
  }

  function receive(data: AnalysisResponse): void {
    if (!active) return;
    if (pending?.revision === data.revision) {
      const { wire, source } = pending;
      pending = undefined;
      if (data.kind === "error") return publish(active, data);
      if (data.kind !== "report") return;
      current = { ...data, wire, proposals: { kind: "pending" } };
      publish(active, current);
      post(fixes, { revision: data.revision, kind: "propose", source, configJson: active.configJson });
      return;
    }
    if (current?.revision !== data.revision || data.kind === "report") return;
    const proposals: ProposalState =
      data.kind === "error"
        ? { kind: "error", message: data.message }
        : data.proposals
          ? { kind: "ready", set: data.proposals }
          : { kind: "unavailable" };
    current = { ...current, proposals };
    publish(active, current);
  }

  function analyze(snapshot: LiveSnapshot, score: Score, requestRevision: number): void {
    try {
      const wire = serializeMnx(score);
      const source = JSON.stringify(wire);
      pending = { revision: requestRevision, wire, source };
      post(lint, { revision: requestRevision, kind: "analyze", source, configJson: snapshot.configJson });
    } catch (error) {
      pending = undefined;
      publish(snapshot, { kind: "error", message: errorMessage(error, "Could not prepare the score for analysis.") });
    }
  }

  return {
    update(snapshot: LiveSnapshot) {
      if (
        active &&
        snapshot.score === active.score &&
        snapshot.documentGeneration === active.documentGeneration &&
        snapshot.configJson === active.configJson
      )
        return;
      active = snapshot;
      pending = undefined;
      current = undefined;
      if (fixes.busy !== undefined) stop(fixes);
      clearTimeout(timer);
      const requestRevision = ++revision;
      const { score } = snapshot;
      publish(snapshot, { kind: score ? "pending" : "idle" });
      if (score) timer = setTimeout(() => analyze(snapshot, score, requestRevision), 450);
    },
    dispose() {
      clearTimeout(timer);
      pending = undefined;
      current = undefined;
      active = undefined;
      stop(lint);
      stop(fixes);
    },
  };
}
