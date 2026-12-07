import * as Comlink from "comlink";
import { setAssetBasePath } from "../basePath";
import { getWasmInitError, initWasm, isWasmReady, setEmitLayoutDebug } from "../wasm";
import { renderPdfBatch } from "./render";
import type { PdfBatchWorkerApi } from "./types";

const api: PdfBatchWorkerApi = {
  async render(basePath, request, onProgress) {
    setAssetBasePath(basePath);
    await initWasm();
    if (!isWasmReady()) throw new Error("Could not initialize the PDF export engine.", { cause: getWasmInitError() });
    setEmitLayoutDebug(false);
    const results = await renderPdfBatch(request, onProgress);
    return Comlink.transfer(
      results,
      results.map((result) => result.bytes.buffer),
    );
  },
};

Comlink.expose(api);
