/**
 * Parity between the main-thread ScoreInfo and the engine's `get_score_info`.
 * Opening a document reads its layout routing metadata from the parsed model
 * instead of parsing the document a second time in the worker, so the two
 * must stay identical field for field. The worker lays out the serialized
 * model, so that serialization is the engine's input here. Skips when the WASM
 * build is absent.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Score } from "@viritura/core";
import { parseMnx, serializeMnx } from "@viritura/format";
import { scoreInfoFromScore } from "../scoreInfo";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "../../../../../..");
const WASM_DIR = resolve(ROOT, "engine/viritura-wasm/pkg-browser");
const WASM_BYTES_PATH = resolve(WASM_DIR, "viritura_wasm_bg.wasm");
const WASM_GLUE_PATH = resolve(WASM_DIR, "viritura_wasm.js");
const WASM_AVAILABLE = existsSync(WASM_BYTES_PATH) && existsSync(WASM_GLUE_PATH);

interface WasmGlue {
  initSync(opts: { module: WebAssembly.Module }): void;
  get_score_info(mnxJson: string): string;
}

let glue: WasmGlue | null = null;

beforeAll(async () => {
  if (!WASM_AVAILABLE) return;
  const imported = (await import(/* @vite-ignore */ pathToFileURL(WASM_GLUE_PATH).href)) as unknown as WasmGlue;
  imported.initSync({ module: new WebAssembly.Module(readFileSync(WASM_BYTES_PATH)) });
  glue = imported;
});

function fixture(path: string): string {
  return readFileSync(resolve(ROOT, path), "utf-8");
}

function parsed(path: string): Score {
  return parseMnx(JSON.parse(fixture(path)));
}

/** The parser mints ids for id-less parts, so only a hand-built model reaches the `#index` fallback. */
function withoutSomePartIds(): Score {
  const score = parsed("mnx/fixtures/notation/orchestral-layout.mnx");
  return {
    ...score,
    parts: score.parts.map((part, index) => {
      if (index % 2 === 0) return part;
      const { id: _id, ...rest } = part;
      return rest;
    }),
  };
}

const cases: [string, () => Score][] = [
  ["parts without stable ids", withoutSomePartIds],
  ["score views", () => parsed("mnx/fixtures/notation/multiple-layouts.mnx")],
  ["feature integration", () => parsed("mnx/fixtures/integration/feature-integration.mnx")],
  ["Rhapsody in Blue", () => parsed("mnx/scores/Rhapsody in Blue.mnx")],
];

(WASM_AVAILABLE ? describe : describe.skip)("scoreInfoFromScore parity with get_score_info", () => {
  it.each(cases)(
    "%s",
    (_name, load) => {
      const score = load();
      const engineInfo: unknown = JSON.parse(glue!.get_score_info(JSON.stringify(serializeMnx(score))));
      expect(scoreInfoFromScore(score)).toStrictEqual(engineInfo);
    },
    60_000,
  );

  it("covers both the id fallback and score views", () => {
    expect(scoreInfoFromScore(withoutSomePartIds()).partIds).toContain("#1");
    expect(scoreInfoFromScore(cases[1][1]()).scoreCount).toBeGreaterThan(0);
  });
});
