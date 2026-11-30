import { describe, expect, it, vi } from "vitest";
import type { PageSetup, Score } from "@viritura/core";
import { prewarmPatchChain } from "../computeDisplayList";
import type { LayoutBackend } from "../layoutBackend";

describe("prewarmPatchChain", () => {
  it("pre-warms scores that contain hidden rests", async () => {
    const applyPatchAndLayout = vi.fn().mockResolvedValue(null);
    const engine = { hasRetainedScore: () => true, applyPatchAndLayout } as unknown as LayoutBackend;
    const score = {
      parts: [
        {
          measures: [{ sequences: [{ content: [{ type: "space", duration: { base: "quarter" } }] }] }],
        },
      ],
    } as unknown as Score;

    await prewarmPatchChain({
      scoreIdx: 0,
      viewMode: "horizon",
      selectedPartIds: undefined,
      expandedCondensingStaves: undefined,
      score,
      engine,
      pageSetupRef: { current: {} as PageSetup },
    });

    expect(applyPatchAndLayout).toHaveBeenCalledTimes(1);
    expect(applyPatchAndLayout.mock.calls[0]?.[0]).toBe("{}");
  });
});
