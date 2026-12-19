import { afterEach, expect, it, vi } from "vitest";
import { parseMnx } from "@viritura/format";
import { createAnalysisSession } from "./analysisSession";
import type { AnalysisRequest, AnalysisResponse } from "./protocol";

const score = parseMnx({ mnx: { version: 1 }, global: { measures: [{}] }, parts: [] });

afterEach(() => vi.useRealTimers());

it("debounces live snapshots and rejects stale results across edits and document changes", () => {
  vi.useFakeTimers();
  const publish = vi.fn();
  const postMessage = vi.fn<(request: AnalysisRequest) => void>();
  const worker = {
    postMessage,
    terminate: vi.fn(),
    onmessage: null as Worker["onmessage"],
    onerror: null as Worker["onerror"],
  };
  const session = createAnalysisSession(publish, () => worker);
  const respond = (response: AnalysisResponse) => worker.onmessage?.(new MessageEvent("message", { data: response }));
  session.update({ score, documentGeneration: 1 });
  vi.advanceTimersByTime(450);
  const first = postMessage.mock.calls[0]![0];

  session.update({ score: { ...score, parts: [{ name: "Local edit", measures: [] }] }, documentGeneration: 1 });
  expect(publish.mock.lastCall?.[1]).toEqual({ kind: "pending" });
  respond({ revision: first.revision, kind: "error", message: "old result" });
  expect(publish.mock.lastCall?.[1]).toEqual({ kind: "pending" });

  const remoteScore = { ...score, parts: [{ name: "Collaborative edit", measures: [] }] };
  session.update({ score: remoteScore, documentGeneration: 1 });
  vi.advanceTimersByTime(450);
  expect(postMessage).toHaveBeenCalledTimes(2);
  const current = postMessage.mock.calls[1]![0];
  expect(JSON.parse(current.source).parts[0].name).toBe("Collaborative edit");
  const report = { schemaVersion: 1, sourceFormat: "mnx", findings: [], coverage: [], limitations: [] } as const;
  respond({
    revision: current.revision,
    kind: "report",
    report: { ...report, findings: [], coverage: [], limitations: [] },
  });
  expect(publish.mock.lastCall?.[1]).toMatchObject({ kind: "report", revision: current.revision });

  session.update({ score: remoteScore, documentGeneration: 2 });
  respond({ revision: current.revision, kind: "error", message: "old document" });
  expect(publish.mock.lastCall?.[0]).toMatchObject({ documentGeneration: 2 });
  expect(publish.mock.lastCall?.[1]).toEqual({ kind: "pending" });
  session.dispose();
  vi.advanceTimersByTime(450);
  expect(postMessage).toHaveBeenCalledTimes(2);
  expect(worker.terminate).toHaveBeenCalledOnce();
});
