import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { collectScoreEventSpans } from "../../packages/core/src/index.ts";
import {
  DiagnosticCollector,
  parseMnxWithDiagnostics,
  serializeMnx,
  validateRawScore,
} from "../../packages/format/src/index.ts";
import { convertMusicXmlToMnx } from "../../packages/musicxml/src/index.ts";

export function importLegatoMusicXml(xml: string) {
  const conversion = new DiagnosticCollector();
  const document = convertMusicXmlToMnx(xml, {
    includeVendorExtensions: true,
    diagnostics: conversion,
  });
  const validation = validateRawScore(document);
  if (!validation.ok) {
    throw new Error(`Imported MNX is invalid: ${JSON.stringify(validation.errors)}`);
  }
  const parsed = parseMnxWithDiagnostics(validation.value);
  const diagnostics = [...conversion.all(), ...parsed.diagnostics];
  if (!parsed.score.global.measures[0]?.time) {
    diagnostics.push({
      severity: "warning",
      code: "missing-initial-meter",
      pointer: "/global/measures/0/time",
      message: "No initial meter recognized. The editor assumes 4/4 and may pad measures; review the source context.",
    });
  }
  if (diagnostics.some((entry) => entry.severity === "error")) {
    throw new Error(`Import reported errors: ${JSON.stringify(diagnostics)}`);
  }
  const spans = collectScoreEventSpans(parsed.score).flat();
  const mainNotes = spans.reduce((count, span) => count + (span.event?.notes?.length ?? 0), 0);
  if (parsed.score.parts.length === 0 || parsed.score.global.measures.length === 0 || mainNotes === 0) {
    throw new Error("Recognition produced no importable music");
  }
  const roundTrip = validateRawScore(serializeMnx(parsed.score));
  if (!roundTrip.ok) {
    throw new Error(`MNX editor round-trip is invalid: ${JSON.stringify(roundTrip.errors)}`);
  }
  return {
    document: validation.value,
    report: {
      status: "unreviewed",
      schemaValid: true,
      editorRoundTripValid: true,
      parts: parsed.score.parts.length,
      stavesPerPart: parsed.score.parts.map((part) => part.staves),
      measures: parsed.score.global.measures.length,
      mainNotes,
      diagnostics,
      recognitionAccuracy: "not measured",
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [input, output, report] = process.argv.slice(2);
  if (!input || !output || !report) {
    throw new Error("Usage: pnpm exec tsx tools/legato-import/index.ts INPUT.musicxml OUTPUT.mnx REPORT.json");
  }
  const result = importLegatoMusicXml(readFileSync(input, "utf8"));
  writeFileSync(output, JSON.stringify(result.document, null, 2) + "\n", { flag: "wx" });
  writeFileSync(report, JSON.stringify(result.report, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify(result.report, null, 2));
}
