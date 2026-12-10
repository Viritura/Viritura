// @vitest-environment node

import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import upstream from "../../../../../mnx/upstream/upstream.json";
import { playgroundCatalog, playgroundCatalogGroups } from "./playgroundCatalog";
import { findPlaygroundDocument, playgroundDocuments } from "./playgroundDocuments";
import { exampleIdFromHash, hashForExampleId } from "./playgroundHash";
import { publishedExamples } from "./publishedExamples";
import { validatePlaygroundSource } from "./usePlaygroundDocument";

describe("MNX playground documents", () => {
  it("includes every published notation example exactly once", () => {
    expect(publishedExamples.map((example) => example.id).sort()).toEqual(
      upstream.examples.map((example) => example.id).sort(),
    );
    expect(new Set(publishedExamples.map((example) => example.id)).size).toBe(publishedExamples.length);
    expect(new Set(publishedExamples.map((example) => example.filename)).size).toBe(publishedExamples.length);
    expect(playgroundCatalog).toHaveLength(publishedExamples.length + 1);
    expect(playgroundCatalogGroups.flatMap((group) => group.items)).toHaveLength(playgroundCatalog.length);
    expect(playgroundCatalog.slice(1).every((example) => example.assetUrl?.startsWith("/mnx-samples/"))).toBe(true);
  });

  it("preserves every upstream document and its matching schema byte-for-byte", () => {
    const fixtures = new URL("../../../../../mnx/upstream/", import.meta.url);
    expect(readdirSync(new URL("examples/", fixtures)).sort()).toEqual(
      publishedExamples.map((example) => example.filename).sort(),
    );
    for (const example of upstream.examples) {
      const source = readFileSync(new URL(`examples/${example.filename}`, fixtures));
      expect(createHash("sha256").update(source).digest("hex"), example.id).toBe(example.sha256);
      expect(validatePlaygroundSource(source.toString("utf8")).document, example.id).toBeDefined();
    }
    const schema = readFileSync(new URL("mnx-schema.json", fixtures));
    expect(createHash("sha256").update(schema).digest("hex")).toBe(upstream.schema.sha256);
    expect((JSON.parse(schema.toString("utf8")) as { $id: string }).$id).toBe(upstream.schema.schemaId);
  });

  it.each([
    "bracket-square",
    "notehead-shapes",
    "key-signature-flips",
    "key-signature-flips-default",
    "note-enclosures",
    "tablature",
    "drumkit",
  ])("loads the official example %s through its stable hash and asset", (id) => {
    expect(playgroundCatalog.find((example) => example.id === id)?.assetUrl).toBe(`/mnx-samples/${id}.mnx`);
    expect(exampleIdFromHash(hashForExampleId(id))).toBe(id);
  });

  it.each([
    ["jumps-dc-al-fine", "D.C. al Fine"],
    ["jumps-ds-al-coda", "D.S. al Coda"],
  ])("publishes the native navigation example %s with its asset and stable hash", (id, title) => {
    expect(publishedExamples.find((example) => example.id === id)).toMatchObject({
      id,
      title,
      filename: `${id}.mnx`,
      group: "Repeats and navigation",
    });
    expect(playgroundCatalog.find((example) => example.id === id)?.assetUrl).toBe(`/mnx-samples/${id}.mnx`);
    expect(exampleIdFromHash(hashForExampleId(id))).toBe(id);
  });

  it("maps example ids to stable hashes and defaults invalid values", () => {
    expect(hashForExampleId("sampler")).toBe("");
    expect(hashForExampleId("multiple-layouts")).toBe("#multiple-layouts");
    expect(exampleIdFromHash("#multiple-layouts")).toBe("multiple-layouts");
    expect(exampleIdFromHash("#missing-example")).toBe("sampler");
    expect(exampleIdFromHash("#%zz")).toBe("sampler");
  });

  it("keeps every curated starter valid", () => {
    for (const document of playgroundDocuments) {
      expect(validatePlaygroundSource(document.source), document.id).toEqual({
        document: JSON.parse(document.source) as object,
      });
    }
  });

  it("beams the three events in the tuplets starter", () => {
    const source = JSON.parse(findPlaygroundDocument("tuplets").source) as {
      parts: Array<{
        measures: Array<{
          beams: Array<{ events: string[] }>;
          sequences: Array<{ content: Array<{ type?: string; content?: Array<{ id?: string }> }> }>;
        }>;
      }>;
    };
    const measure = source.parts[0]!.measures[0]!;
    const tuplet = measure.sequences[0]!.content.find((event) => event.type === "tuplet")!;

    expect(tuplet.content?.map((event) => event.id)).toEqual(["tuplet-1", "tuplet-2", "tuplet-3"]);
    expect(measure.beams).toEqual([{ events: ["tuplet-1", "tuplet-2", "tuplet-3"] }]);
  });

  it("reports malformed JSON before schema validation", () => {
    const result = validatePlaygroundSource('{"mnx":');

    expect(result.document).toBeUndefined();
    expect(result.error).toMatch(/^JSON:/);
  });

  it("leaves schema diagnostics to Monaco", () => {
    const result = validatePlaygroundSource(JSON.stringify({ mnx: { version: 1 } }));

    expect(result).toEqual({ document: { mnx: { version: 1 } } });
  });

  it("falls back to the first starter for an unknown id", () => {
    expect(findPlaygroundDocument("missing")).toBe(playgroundDocuments[0]);
  });
});
