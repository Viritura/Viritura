import { afterEach, expect, it, vi } from "vitest";
import { parseMnx } from "@viritura/format";
import { createAnalysisSession } from "./analysisSession";
import type { AnalysisRequest, AnalysisResponse } from "./protocol";

const score = parseMnx({ mnx: { version: 1 }, global: { measures: [{}] }, parts: [] });
const report = { schemaVersion: 1, sourceFormat: "mnx", findings: [], coverage: [], limitations: [] } as const;
const configJson = "{}";

afterEach(() => vi.useRealTimers());

function fakeWorkers() {
  const workers: {
    postMessage: ReturnType<typeof vi.fn<(request: AnalysisRequest) => void>>;
    terminate: ReturnType<typeof vi.fn>;
    onmessage: Worker["onmessage"];
    onerror: Worker["onerror"];
  }[] = [];
  const make = () => {
    const worker = {
      postMessage: vi.fn<(request: AnalysisRequest) => void>(),
      terminate: vi.fn(),
      onmessage: null as Worker["onmessage"],
      onerror: null as Worker["onerror"],
    };
    workers.push(worker);
    return worker;
  };
  const respond = (index: number, response: AnalysisResponse) =>
    workers[index]!.onmessage?.(new MessageEvent("message", { data: response }));
  return { workers, make, respond };
}

it("debounces live snapshots and rejects stale results across edits and document changes", () => {
  vi.useFakeTimers();
  const publish = vi.fn();
  const { workers, make, respond } = fakeWorkers();
  const session = createAnalysisSession(publish, make);
  session.update({ score, documentGeneration: 1, configJson });
  vi.advanceTimersByTime(450);
  const lint = workers[0]!;
  const first = lint.postMessage.mock.calls[0]![0];
  expect(first.kind).toBe("analyze");

  session.update({
    score: { ...score, parts: [{ name: "Local edit", measures: [] }] },
    documentGeneration: 1,
    configJson,
  });
  expect(publish.mock.lastCall?.[1]).toEqual({ kind: "pending" });
  respond(0, { revision: first.revision, kind: "error", message: "old result" });
  expect(publish.mock.lastCall?.[1]).toEqual({ kind: "pending" });

  const remoteScore = { ...score, parts: [{ name: "Collaborative edit", measures: [] }] };
  session.update({ score: remoteScore, documentGeneration: 1, configJson });
  vi.advanceTimersByTime(450);
  expect(lint.postMessage).toHaveBeenCalledTimes(2);
  const current = lint.postMessage.mock.calls[1]![0];
  expect(JSON.parse(current.source).parts[0].name).toBe("Collaborative edit");
  respond(0, { revision: current.revision, kind: "report", report: { ...report, findings: [] } });
  expect(publish.mock.lastCall?.[1]).toMatchObject({ kind: "report", revision: current.revision });

  session.update({ score: remoteScore, documentGeneration: 2, configJson });
  respond(0, { revision: current.revision, kind: "error", message: "old document" });
  expect(publish.mock.lastCall?.[0]).toMatchObject({ documentGeneration: 2 });
  expect(publish.mock.lastCall?.[1]).toEqual({ kind: "pending" });
  session.dispose();
  vi.advanceTimersByTime(450);
  expect(lint.postMessage).toHaveBeenCalledTimes(2);
  expect(lint.terminate).toHaveBeenCalledOnce();
});

it("proposes fixes in a separate worker after the report and abandons them when the score changes", () => {
  vi.useFakeTimers();
  const publish = vi.fn();
  const { workers, make, respond } = fakeWorkers();
  const session = createAnalysisSession(publish, make);
  session.update({ score, documentGeneration: 1, configJson });
  vi.advanceTimersByTime(450);
  const analyzed = workers[0]!.postMessage.mock.calls[0]![0];
  respond(0, { revision: analyzed.revision, kind: "report", report: { ...report, findings: [] } });
  expect(publish.mock.lastCall?.[1]).toMatchObject({ kind: "report", proposals: { kind: "pending" } });
  const propose = workers[1]!.postMessage.mock.calls[0]![0];
  expect(propose).toEqual({ ...analyzed, kind: "propose" });

  const set = { sha256: "digest", proposals: [] };
  respond(1, { revision: propose.revision, kind: "proposals", proposals: set });
  expect(publish.mock.lastCall?.[1]).toMatchObject({ kind: "report", proposals: { kind: "ready", set } });

  session.update({ score: { ...score, parts: [{ name: "Edit", measures: [] }] }, documentGeneration: 1, configJson });
  vi.advanceTimersByTime(450);
  const next = workers[0]!.postMessage.mock.calls[1]![0];
  respond(0, { revision: next.revision, kind: "report", report: { ...report, findings: [] } });
  expect(workers[1]!.terminate).not.toHaveBeenCalled();
  session.update({ score, documentGeneration: 1, configJson });
  expect(workers[1]!.terminate).toHaveBeenCalledOnce();
  respond(1, { revision: next.revision, kind: "proposals", proposals: set });
  expect(publish.mock.lastCall?.[1]).toEqual({ kind: "pending" });
  session.dispose();
});

it("rechecks the same score after a config edit and gives proposals the same config", () => {
  vi.useFakeTimers();
  const publish = vi.fn();
  const { workers, make, respond } = fakeWorkers();
  const session = createAnalysisSession(publish, make);
  session.update({ score, documentGeneration: 1, configJson });
  vi.advanceTimersByTime(450);
  const before = workers[0]!.postMessage.mock.lastCall![0];

  const changed = '{"rules":{"rhythm/tie-pitch":"off"}}';
  session.update({ score, documentGeneration: 1, configJson: changed });
  respond(0, { revision: before.revision, kind: "report", report: { ...report, coverage: [] } });
  expect(publish.mock.lastCall?.[1]).toEqual({ kind: "pending" });
  expect(workers).toHaveLength(1);

  vi.advanceTimersByTime(450);
  const request = workers[0]!.postMessage.mock.lastCall![0];
  expect(request).toMatchObject({ kind: "analyze", source: before.source, configJson: changed });
  respond(0, { revision: request.revision, kind: "report", report: { ...report, coverage: [] } });
  expect(workers[1]!.postMessage).toHaveBeenCalledWith({ ...request, kind: "propose" });
  session.dispose();
});
