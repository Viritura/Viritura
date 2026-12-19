import init, { analyze } from "@viritura/scorelint-wasm";
import wasmUrl from "@viritura/scorelint-wasm/scorelint_wasm_bg.wasm?url";
import type { AnalysisRequest, AnalysisResponse } from "./protocol";
import { parseReport } from "./report";

let ready: ReturnType<typeof init> | undefined;

self.onmessage = async ({ data }: MessageEvent<AnalysisRequest>) => {
  const { revision, source } = data;
  let response: AnalysisResponse;
  try {
    ready ??= init({ module_or_path: wasmUrl }).catch((error: unknown) => {
      ready = undefined;
      throw error;
    });
    await ready;
    response = { revision, kind: "report", report: parseReport(analyze(source, "mnx", "{}")) };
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
