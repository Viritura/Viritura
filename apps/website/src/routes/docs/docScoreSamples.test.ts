import { describe, expect, it } from "vitest";
import { validateRawScore } from "@viritura/format";
import { docScoreSampleSources, loadDocScoreSample } from "./docScoreSamples";
import { DOC_PAGES } from "./docsManifest";
import { renderDoc } from "./renderDoc";

const references = DOC_PAGES.flatMap((page) =>
  renderDoc(page.raw).scores.map((score) => ({ page: page.slug, ...score })),
);

describe("guide score samples", () => {
  it("references at least one sample", () => {
    expect(references.length).toBeGreaterThan(0);
  });

  it.each(references)("$page uses a valid, described $src", async ({ src, score, description }) => {
    expect(docScoreSampleSources()).toContain(src);
    expect(description.length).toBeGreaterThanOrEqual(20);
    const document: unknown = JSON.parse(await loadDocScoreSample(src));
    const result = validateRawScore(document);
    expect(result.ok ? [] : result.errors).toEqual([]);
    if (score !== undefined) {
      const names = result.ok ? (result.value.scores ?? []).map((entry) => entry.name) : [];
      expect(names).toContain(score);
    }
  });

  it("rejects unknown samples", async () => {
    await expect(loadDocScoreSample("fixtures/notation/missing.mnx")).rejects.toThrow("Unknown score sample");
  });
});
