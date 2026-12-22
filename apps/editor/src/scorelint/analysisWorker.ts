import * as scorelint from "@viritura/scorelint-wasm";
import wasmUrl from "@viritura/scorelint-wasm/scorelint_wasm_bg.wasm?url";
import { runWithDefaultPresetFallback } from "./projectConfig";
import type { AnalysisRequest, AnalysisResponse } from "./protocol";
import { parseProposalSet } from "./proposals";
import { parseReport } from "./report";

const { default: init, analyze } = scorelint;
// Fix proposals arrived after the first published package; older builds analyze only.
const { proposeFixes } = scorelint as Partial<Record<"proposeFixes", typeof scorelint.analyze>>;

let ready: ReturnType<typeof init> | undefined;

async function sha256(source: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(source));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function run({ revision, kind, source, configJson }: AnalysisRequest): Promise<AnalysisResponse> {
  const check = kind === "analyze" ? analyze : proposeFixes;
  if (!check) return { revision, kind: "proposals", proposals: null };
  const result = runWithDefaultPresetFallback(configJson, (json) => check(source, "mnx", json));
  if (kind === "analyze") return { revision, kind: "report", report: parseReport(result) };
  const proposals = parseProposalSet(result);
  if (proposals.sha256 !== (await sha256(source))) {
    throw new Error("Scorelint proposed fixes for a different snapshot.");
  }
  return { revision, kind: "proposals", proposals };
}

self.onmessage = async ({ data }: MessageEvent<AnalysisRequest>) => {
  const { revision } = data;
  let response: AnalysisResponse;
  try {
    ready ??= init({ module_or_path: wasmUrl }).catch((error: unknown) => {
      ready = undefined;
      throw error;
    });
    await ready;
    response = await run(data);
  } catch (error) {
    response = {
      revision,
      kind: "error",
      message:
        error instanceof Error ? error.message : typeof error === "string" ? error : "Scorelint analysis failed.",
    };
  }
  self.postMessage(response);
};
