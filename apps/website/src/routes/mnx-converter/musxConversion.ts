import { recoverInvalidSequences } from "@viritura/format";
import type { MnxDiagnostic, MnxDocument } from "@viritura/musicxml";
import type { MusxImporter, MusxImportResult } from "@viritura/musx-import";

export interface MusxConversion {
  result: MnxDocument;
  diagnostics: MnxDiagnostic[];
}

export function isMusxFilename(name: string): boolean {
  return name.toLowerCase().endsWith(".musx");
}

function denigmaDiagnostics(conversion: MusxImportResult): MnxDiagnostic[] {
  const messages: MnxDiagnostic[] = [];
  for (const { severity, message } of conversion.diagnostics) {
    if (severity === "verbose") continue;
    messages.push({ pointer: "", message, severity, code: "denigma" });
  }
  for (const gap of conversion.gapOutcomes) {
    if (gap.disposition === "handled") continue;
    const kind = gap.subtype ? `${gap.type} (${gap.subtype})` : gap.type;
    const outcome = gap.disposition === "unhandled" ? "was not preserved" : "was only partly preserved";
    messages.push({
      pointer: "",
      message: `Finale ${kind} ${outcome}${gap.reason ? `: ${gap.reason}` : "."}`,
      severity: "warning",
      code: `denigma-gap-${gap.type}`,
    });
  }
  return messages;
}

function hasMusic(document: unknown): boolean {
  const parts = (document as { parts?: Array<{ measures?: Array<{ sequences?: Array<{ content?: unknown[] }> }> }> })
    .parts;
  return (parts ?? []).some((part) =>
    (part.measures ?? []).some((measure) => (measure.sequences ?? []).some((sequence) => sequence.content?.length)),
  );
}

let importer: Promise<{ importer: MusxImporter; maxBytes: number }> | undefined;

/** One worker serves every Finale file on the page, so Denigma's WebAssembly is
 *  fetched and compiled once rather than per file. */
function loadImporter(): Promise<{ importer: MusxImporter; maxBytes: number }> {
  importer ??= import("@viritura/musx-import").then(({ createMusxImporter, MAX_MUSX_BYTES }) => ({
    importer: createMusxImporter(),
    maxBytes: MAX_MUSX_BYTES,
  }));
  return importer;
}

/**
 * Convert a Finale `.musx` file with Denigma. The importer and its WebAssembly
 * are loaded on first use so MusicXML-only visitors never download them.
 */
export async function convertMusxFile(file: File): Promise<MusxConversion> {
  const { importer, maxBytes } = await loadImporter();
  if (file.size > maxBytes) throw new Error("Finale files larger than 64 MiB cannot be converted.");
  const conversion = await importer.convert(await file.arrayBuffer(), file.name, { includeTempoTool: true });

  let parsed: unknown;
  try {
    parsed = JSON.parse(conversion.mnxJson);
  } catch {
    throw new Error("Denigma did not produce a readable MNX document.");
  }
  // Empty only the voices that fail validation so one problem passage does not
  // prevent the rest of the score from previewing.
  const { document, recovered, validation } = recoverInvalidSequences(parsed);
  if (!validation.ok) {
    const [error] = validation.errors;
    throw new Error(`Denigma produced MNX that does not validate: ${error?.pointer || "/"} ${error?.message ?? ""}`);
  }

  if (recovered.length > 0 && !hasMusic(document)) {
    throw new Error(`Denigma produced MNX that does not validate: ${recovered[0]?.errors[0]?.message ?? ""}`);
  }

  const diagnostics = denigmaDiagnostics(conversion);
  for (const sequence of recovered) {
    const where = `${sequence.partName ?? `Part ${sequence.partIndex + 1}`}, measure ${sequence.measureIndex + 1}`;
    diagnostics.push({
      pointer: `/parts/${sequence.partIndex}/measures/${sequence.measureIndex}/sequences/${sequence.sequenceIndex}`,
      message: `${where}: removed a voice that did not validate (${sequence.errors[0]?.message ?? "invalid content"}).`,
      severity: "warning",
      code: "invalid-sequence-removed",
    });
  }
  return { result: document as MnxDocument, diagnostics };
}
