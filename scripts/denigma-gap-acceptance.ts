import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { MNX_SCHEMA_VERSION, validateRawScore } from "../packages/format/src/index";
import { applyDenigmaGapReport, type DenigmaGap, type DenigmaGapReport } from "../packages/musx-import/src/index";

interface DenigmaModule {
  HEAPU8: Uint8Array;
  UTF8ToString(pointer: number): string;
  _denigma_malloc(size: number): number;
  _denigma_free(pointer: number): void;
  _denigma_commit(): number;
  _denigma_convert(
    data: number,
    size: number,
    sourceName: number,
    format: number,
    includeTempo: number,
    allFontsAvailable: number,
    useFinaleRestPosition: number,
    indentSpaces: number,
    cueLayer: number,
    pitchDisplayMode: number,
    selectedOutputs: number,
    selectedOutputCount: number,
    writeGapReport: number,
    validate: number,
    dropUnknownArticulations: number,
  ): number;
  _denigma_result_success(result: number): number;
  _denigma_result_output_count(result: number): number;
  _denigma_result_output_data(result: number, index: number): number;
  _denigma_result_output_size(result: number, index: number): number;
  _denigma_result_gap_report_data(result: number): number;
  _denigma_result_gap_report_size(result: number): number;
  _denigma_result_diagnostic_count(result: number): number;
  _denigma_result_diagnostic_message(result: number, index: number): number;
  _denigma_result_destroy(result: number): void;
}
interface GapExpectation {
  type: string;
  subtype?: string;
  disposition?: "handled" | "unhandled";
}

interface AcceptanceCase {
  file: string;
  gaps: GapExpectation[];
}

const [, , modulePath, fixtureRoot, expectedCommit] = process.argv;
if (!modulePath || !fixtureRoot || !expectedCommit) {
  throw new Error("usage: tsx denigma-gap-acceptance.ts <denigma.js> <fixture-directory> <expected-commit>");
}

const loadedModule = (await import(pathToFileURL(resolve(modulePath)).href)) as {
  default: () => Promise<DenigmaModule>;
};
const module = await loadedModule.default();
const DENIGMA_FORMAT_MNX = 1;
const outputMnxDocumentVersions = new Set<number>();
let outputWithoutMnxDocumentVersion = false;
const actualCommit = module.UTF8ToString(module._denigma_commit()).replace(/-dirty$/, "");
if (!expectedCommit.startsWith(actualCommit)) {
  throw new Error(`Denigma module reports commit ${actualCommit}, expected ${expectedCommit}.`);
}

const CASES: AcceptanceCase[] = [
  { file: "chords.musx", gaps: [{ type: "chord-symbol", subtype: "chord-symbol" }] },
  { file: "measure_text.musx", gaps: [{ type: "text-block", subtype: "text-block" }] },
  { file: "note_shapes.musx", gaps: [] },
  {
    file: "tablature.musx",
    gaps: [
      { type: "tablature", disposition: "unhandled" },
      { type: "clef", disposition: "unhandled" },
      { type: "staff-state", disposition: "unhandled" },
    ],
  },
  {
    file: "page_text.musx",
    gaps: [{ type: "page-text", subtype: "page-text" }, { type: "page-format" }, { type: "system-format" }],
  },
  { file: "slurs_2staves.musx", gaps: [] },
  {
    file: "techniques.musx",
    gaps: [
      { type: "expression", subtype: "technique-text" },
      { type: "articulation", disposition: "unhandled" },
    ],
  },
  { file: "rehearsal_marks.musx", gaps: [{ type: "expression", subtype: "rehearsal-mark" }] },
  { file: "tempo_varied_staves.musx", gaps: [{ type: "expression", subtype: "tempo-alteration" }] },
  { file: "glissando.musx", gaps: [{ type: "smart-shape", subtype: "glissando" }] },
  {
    file: "smartshape_lines.musx",
    gaps: [
      { type: "smart-shape", subtype: "trill" },
      { type: "smart-shape", subtype: "trill-extension" },
    ],
  },
];

function gapSubtype(gap: DenigmaGap): string | undefined {
  if (gap.type === "chord-symbol") return "chord-symbol";
  if (gap.type === "text-block" || gap.type === "page-text") return gap.type;
  if (gap.type === "articulation") {
    const articulation = gap["articulation"];
    return typeof articulation === "object" &&
      articulation !== null &&
      !Array.isArray(articulation) &&
      typeof articulation["type"] === "string"
      ? articulation["type"]
      : undefined;
  }
  if (gap.type === "notehead") {
    const notehead = gap["notehead"];
    return typeof notehead === "object" &&
      notehead !== null &&
      !Array.isArray(notehead) &&
      typeof notehead["shape"] === "string"
      ? notehead["shape"]
      : undefined;
  }
  const payload = gap.type === "expression" ? gap["expression"] : gap["smartShape"];
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) return undefined;
  const key = gap.type === "expression" ? "type" : "shapeType";
  return typeof payload[key] === "string" ? payload[key] : undefined;
}

function readUtf8(pointer: number, size: number): string {
  return new TextDecoder().decode(module.HEAPU8.slice(pointer, pointer + size));
}

function records(value: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(value)) return value.flatMap(records);
  if (typeof value !== "object" || value === null) return [];
  return [value as Record<string, unknown>, ...Object.values(value).flatMap(records)];
}

function assertCaseSpecificAdaptations(
  testCase: AcceptanceCase,
  parsed: unknown,
  gapReport: DenigmaGapReport,
  outcomes: ReturnType<typeof applyDenigmaGapReport>["outcomes"],
): void {
  if (testCase.file === "note_shapes.musx") {
    const noteheads = records(parsed).filter((entry) => "notehead" in entry);
    if (!noteheads.length || gapReport.gaps.some((gap) => gap.type === "notehead")) {
      throw new Error("note_shapes.musx must carry native MNX noteheads without notehead gaps.");
    }
  }
  if (
    testCase.file === "measure_text.musx" &&
    outcomes.some((entry) => entry.type === "text-block" && entry.disposition === "unhandled")
  ) {
    throw new Error("measure_text.musx left a text-block frame gap unhandled.");
  }
  if (testCase.file === "chords.musx") {
    const diagramGapIndexes = gapReport.gaps.flatMap((gap, index) => {
      if (gap.type !== "chord-symbol") return [];
      const chord = gap["chord"];
      const key = typeof chord === "object" && chord !== null && !Array.isArray(chord) ? chord["fretboard"] : undefined;
      return typeof key === "string" && gapReport.fretboards?.[key]?.kind === "diagram" ? [index] : [];
    });
    const importedFrames = records(parsed).filter(
      (entry) =>
        typeof entry["partId"] === "string" &&
        typeof entry["frameStrings"] === "number" &&
        typeof entry["frameFrets"] === "number" &&
        Array.isArray(entry["frameNotes"]),
    );
    if (
      diagramGapIndexes.length !== 23 ||
      importedFrames.length !== diagramGapIndexes.length ||
      diagramGapIndexes.some((index) => outcomes[index]?.disposition === "unhandled")
    ) {
      throw new Error(
        `chords.musx expected 23 imported fretboard diagrams; found ${importedFrames.length} for ${diagramGapIndexes.length} diagram gaps.`,
      );
    }
  }
  if (testCase.file === "page_text.musx") {
    const pageFrames = records(parsed).filter(
      (entry) => typeof entry["id"] === "string" && entry["id"].startsWith("denigma-page-text-"),
    );
    if (
      !pageFrames.length ||
      outcomes.some((entry) => entry.type === "page-text" && entry.disposition === "unhandled")
    ) {
      throw new Error("page_text.musx did not adapt its page-text placements.");
    }
    assertPageSetups(parsed);
  }
}

/** The score view supplies the default profile; the part's view overrides what differs. */
function assertPageSetups(parsed: unknown): void {
  const all = records(parsed);
  const setups = {
    defaults: all.find((entry) => "pageSetupDefaults" in entry)?.["pageSetupDefaults"],
    overrides: all.filter((entry) => "pageSetup" in entry).map((entry) => entry["pageSetup"]),
  };
  const expected = {
    defaults: {
      score: {
        width: 254,
        height: 330.2,
        orientation: "portrait",
        margins: { top: 25.4, right: 25.4, bottom: 25.4, left: 27.5167 },
        spatiumMm: 1.4817,
      },
    },
    overrides: [
      {
        width: 215.9,
        height: 279.4,
        spatiumMm: 1.808,
        margins: { top: 15.875, right: 12.7, bottom: 15.875, left: 12.7 },
      },
    ],
  };
  if (JSON.stringify(setups) !== JSON.stringify(expected)) {
    throw new Error(`page_text.musx imported unexpected page setups: ${JSON.stringify(setups)}.`);
  }
}

function assertNativeTextPreserved(testCase: AcceptanceCase, output: string, parsed: unknown): void {
  const sourceTexts = records(JSON.parse(output)).filter((entry) => Array.isArray(entry["text"]));
  const adaptedTexts = records(parsed).filter((entry) => Array.isArray(entry["text"]));
  if (testCase.file === "techniques.musx" && !sourceTexts.length) {
    throw new Error("techniques.musx must emit native positioned text.");
  }
  for (const text of sourceTexts) {
    const matches = adaptedTexts.filter((entry) => entry["id"] === text["id"]);
    if (
      matches.length !== 1 ||
      JSON.stringify(matches[0]?.["position"]) !== JSON.stringify(text["position"]) ||
      matches[0]?.["voice"] !== text["voice"]
    ) {
      throw new Error(`${testCase.file} duplicated native text or changed its voice/position.`);
    }
  }
}

function assertExpectedGaps(
  testCase: AcceptanceCase,
  outcomes: ReturnType<typeof applyDenigmaGapReport>["outcomes"],
): void {
  for (const expected of testCase.gaps) {
    const matching = outcomes.filter(
      (entry) => entry.type === expected.type && (expected.subtype === undefined || entry.subtype === expected.subtype),
    );
    if (matching.length === 0) {
      throw new Error(`${testCase.file} did not report the expected ${expected.type}/${expected.subtype} gap.`);
    }
    if (expected.disposition && !matching.some((entry) => entry.disposition === expected.disposition)) {
      throw new Error(
        `${testCase.file} did not classify its ${expected.type}/${expected.subtype} gap as ${expected.disposition}.`,
      );
    }
    if (!expected.disposition && matching.every((entry) => entry.disposition === "unhandled")) {
      throw new Error(`${testCase.file} left every ${expected.type}/${expected.subtype} gap unhandled.`);
    }
  }
}

function assertAdaptedOutput(
  testCase: AcceptanceCase,
  output: string,
  gapReport: DenigmaGapReport,
  outputMnxDocumentVersion: number | undefined,
): void {
  const adaptation = applyDenigmaGapReport(output, gapReport);
  const parsed = JSON.parse(adaptation.mnxJson) as unknown;
  const validation = validateRawScore(parsed);
  if (!validation.ok) {
    const first = validation.errors[0];
    throw new Error(
      `${testCase.file} produced output unsupported by MNX schema v${MNX_SCHEMA_VERSION} (document version ${outputMnxDocumentVersion ?? "unknown"}): ${first?.pointer || "/"} ${first?.message || "unknown error"}. Update the Denigma producer; no old-draft adapter is applied.`,
    );
  }
  if (adaptation.outcomes.length !== gapReport.gaps.length) {
    throw new Error(`${testCase.file} did not produce one adapter outcome per gap.`);
  }
  if (adaptation.outcomes.some((entry) => entry.type === "text-formatting" && entry.disposition === "unhandled")) {
    throw new Error(`${testCase.file} left native text-formatting ranges unhandled.`);
  }
  assertCaseSpecificAdaptations(testCase, parsed, gapReport, adaptation.outcomes);
  assertNativeTextPreserved(testCase, output, parsed);
  assertExpectedGaps(testCase, adaptation.outcomes);
}

async function convertFixture(testCase: AcceptanceCase): Promise<void> {
  const input = await readFile(resolve(fixtureRoot, testCase.file));
  const inputPointer = module._denigma_malloc(input.byteLength);
  const name = new TextEncoder().encode(`${testCase.file}\0`);
  const namePointer = module._denigma_malloc(name.byteLength);

  try {
    module.HEAPU8.set(input, inputPointer);
    module.HEAPU8.set(name, namePointer);
    const result = module._denigma_convert(
      inputPointer,
      input.byteLength,
      namePointer,
      DENIGMA_FORMAT_MNX,
      1,
      0,
      0,
      -1,
      0,
      0,
      0,
      0,
      1,
      0,
      0,
    );
    if (!result) throw new Error(`Denigma returned no result for ${testCase.file}.`);
    try {
      const diagnostics = Array.from({ length: module._denigma_result_diagnostic_count(result) }, (_, index) =>
        module.UTF8ToString(module._denigma_result_diagnostic_message(result, index)),
      );
      if (module._denigma_result_success(result) !== 1) {
        throw new Error(diagnostics.join("\n") || `Denigma conversion failed for ${testCase.file}.`);
      }
      const outputCount = module._denigma_result_output_count(result);
      if (outputCount !== 1) {
        throw new Error(`Denigma produced ${outputCount} outputs for ${testCase.file}; expected one MNX document.`);
      }
      const outputSize = module._denigma_result_output_size(result, 0);
      const output = readUtf8(module._denigma_result_output_data(result, 0), outputSize);
      const outputDocument = JSON.parse(output) as unknown;
      const outputVersion =
        typeof outputDocument === "object" &&
        outputDocument !== null &&
        "mnx" in outputDocument &&
        typeof outputDocument.mnx === "object" &&
        outputDocument.mnx !== null &&
        "version" in outputDocument.mnx &&
        typeof outputDocument.mnx.version === "number"
          ? outputDocument.mnx.version
          : undefined;
      if (outputVersion === undefined) {
        outputWithoutMnxDocumentVersion = true;
      } else {
        outputMnxDocumentVersions.add(outputVersion);
      }
      if (output.includes("-dirty")) {
        throw new Error(`Denigma output for ${testCase.file} reports a dirty source checkout.`);
      }
      const gapPointer = module._denigma_result_gap_report_data(result);
      const gapSize = module._denigma_result_gap_report_size(result);
      if (!gapPointer || !gapSize) {
        throw new Error(`Denigma returned no MNX conversion gap report for ${testCase.file}.`);
      }
      const gapReport = JSON.parse(readUtf8(gapPointer, gapSize)) as DenigmaGapReport;
      if (
        gapReport.schemaVersion !== 10 ||
        !Array.isArray(gapReport.gaps) ||
        (gapReport.fonts !== undefined &&
          (!gapReport.fonts || typeof gapReport.fonts !== "object" || Array.isArray(gapReport.fonts)))
      ) {
        throw new Error(`Denigma returned an invalid MNX conversion gap report for ${testCase.file}.`);
      }
      for (const expected of testCase.gaps) {
        const found = gapReport.gaps.some(
          (gap) =>
            gap.type === expected.type && (expected.subtype === undefined || gapSubtype(gap) === expected.subtype),
        );
        if (!found) {
          throw new Error(`${testCase.file} did not report the expected ${expected.type}/${expected.subtype} gap.`);
        }
      }
      assertAdaptedOutput(testCase, output, gapReport, outputVersion);
      console.log(
        `Converted and adapted ${testCase.file} (${input.byteLength} bytes) to ${outputSize} MNX bytes with ${gapReport.gaps.length} gaps.`,
      );
    } finally {
      module._denigma_result_destroy(result);
    }
  } finally {
    module._denigma_free(inputPointer);
    module._denigma_free(namePointer);
  }
}

for (const testCase of CASES) {
  await convertFixture(testCase);
}

const denigmaMnxDocumentVersion =
  !outputWithoutMnxDocumentVersion && outputMnxDocumentVersions.size === 1
    ? outputMnxDocumentVersions.values().next().value
    : undefined;
console.log(`DENIGMA_MNX_DOCUMENT_VERSION=${denigmaMnxDocumentVersion ?? "unknown"}`);
