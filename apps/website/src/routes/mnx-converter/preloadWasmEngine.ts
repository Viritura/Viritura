import { SCORE_ENGINE_ASSET_BASE_URL } from "../../scoreEngineAssets";

/**
 * Preload the WASM engine in the background so the first conversion
 * doesn't have to wait for the wasm + font fetch.
 */
export async function preloadWasmEngine(): Promise<void> {
  try {
    const { loadEngine } = await import("@viritura/score-viewer-react");
    await loadEngine({ assetBaseUrl: SCORE_ENGINE_ASSET_BASE_URL });
  } catch {
    // The preview reports loading errors when it mounts.
  }
}
