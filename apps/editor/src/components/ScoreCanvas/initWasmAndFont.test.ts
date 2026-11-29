import { afterEach, expect, it, vi } from "vitest";
import { initWasm } from "@viritura/renderer";
import { initWasmAndFont } from "./initWasmAndFont";

vi.mock("@viritura/renderer", () => ({
  initWasm: vi.fn(),
  loadMusicFont: vi.fn(async () => undefined),
  isWasmReady: vi.fn(),
  GlyphAtlas: vi.fn(),
  PageCache: vi.fn(),
}));

afterEach(() => vi.restoreAllMocks());

it.each([false, true])("reports bootstrap failures only while mounted (disposed=%s)", async (disposed) => {
  let reject!: (error: Error) => void;
  vi.mocked(initWasm).mockImplementation(
    () =>
      new Promise((_resolve, fail) => {
        reject = fail;
      }),
  );
  const error = new Error("WASM unavailable");
  const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const onError = vi.fn();
  const cleanup = initWasmAndFont({
    atlasFontSize: 64,
    backendRef: { current: null },
    glyphAtlasRef: { current: null },
    pageCacheRef: { current: null },
    emitLayoutDebug: false,
    keepLayoutBackendAlive: false,
    setWasmReady: vi.fn(),
    onError,
  });
  if (disposed) cleanup();
  reject(error);
  await vi.waitFor(() =>
    expect(consoleError).toHaveBeenCalledWith("[Layout] Score renderer initialization failed:", error),
  );
  if (disposed) expect(onError).not.toHaveBeenCalled();
  else expect(onError).toHaveBeenCalledWith(error);
  cleanup();
});
