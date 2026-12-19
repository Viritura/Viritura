import { describe, expect, it } from "vitest";
import { act, render } from "@testing-library/react";
import { parseMnx } from "@viritura/format";
import { DocumentProvider, useDocumentStoreApi } from "../DocumentContext";
import { DocumentHistoryProvider } from "../DocumentHistoryProvider";
import { useHistoryStoreInstance, type HistoryStore } from "../historyStore";

const mnx = (step: string) =>
  JSON.stringify({
    mnx: { version: 1 },
    global: { measures: [{ time: { count: 4, unit: 4 } }] },
    parts: [
      {
        name: "P1",
        measures: [
          {
            sequences: [
              {
                content: [{ type: "event", duration: { base: "quarter" }, notes: [{ pitch: { step, octave: 4 } }] }],
              },
            ],
          },
        ],
      },
    ],
  });

describe("DocumentHistoryProvider", () => {
  it("shares one history store across sibling activities and restores the document on undo", () => {
    const seen: HistoryStore[] = [];
    let documentStore: ReturnType<typeof useDocumentStoreApi> | undefined;
    function WriteConsumer() {
      seen.push(useHistoryStoreInstance());
      documentStore = useDocumentStoreApi();
      return null;
    }
    function ReviewConsumer() {
      seen.push(useHistoryStoreInstance());
      return null;
    }

    render(
      <DocumentProvider>
        <DocumentHistoryProvider>
          <WriteConsumer />
          <ReviewConsumer />
        </DocumentHistoryProvider>
      </DocumentProvider>,
    );

    const [writeHistory, reviewHistory] = seen;
    expect(writeHistory).toBeDefined();
    expect(reviewHistory).toBe(writeHistory);

    const before = mnx("C");
    const after = mnx("D");
    act(() => {
      reviewHistory?.getState().reset(before);
      documentStore?.getState().loadScore(parseMnx(JSON.parse(after)), undefined, after, true);
      writeHistory?.getState().pushState(after, "Change pitch");
    });
    act(() => {
      writeHistory?.getState().undo();
    });

    const restored = JSON.parse(documentStore?.getState().mnxJson ?? "{}") as {
      parts: { measures: { sequences: { content: { notes?: { pitch: { step: string } }[] }[] }[] }[] }[];
    };
    expect(restored.parts[0]?.measures[0]?.sequences[0]?.content[0]?.notes?.[0]?.pitch.step).toBe("C");
  });
});
