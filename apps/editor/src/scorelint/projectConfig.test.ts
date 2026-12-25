import { expect, it, vi } from "vitest";
import {
  configuredRuleIds,
  projectRuleLevel,
  readProjectConfig,
  saveRuleLevel,
  runWithDefaultPresetFallback,
} from "./projectConfig";

function fakeFolder(initial: string | null) {
  let contents = initial;
  const write = vi.fn(async (value: string) => {
    contents = value;
  });
  const handle = {
    getFile: async () => ({ text: async () => contents }),
    createWritable: async () => ({ write, close: async () => {} }),
  };
  const folder = {
    getFileHandle: vi.fn(async (_name: string, options?: { create?: boolean }) => {
      if (contents === null && !options?.create) throw new DOMException("Missing", "NotFoundError");
      return handle;
    }),
  } as unknown as FileSystemDirectoryHandle;
  return { folder, write, replace: (value: string) => (contents = value) };
}

it("creates a project config only when a rule is edited", async () => {
  const { folder, write } = fakeFolder(null);
  const config = await readProjectConfig(folder);
  expect(config.source).toBeNull();
  expect(folder.getFileHandle).toHaveBeenCalledExactlyOnceWith("scorelint.json");
  expect(write).not.toHaveBeenCalled();

  const saved = await saveRuleLevel(folder, config, "rhythm/tie-pitch", "off");
  expect(folder.getFileHandle).toHaveBeenCalledWith("scorelint.json", { create: true });
  expect(projectRuleLevel(saved, "rhythm/tie-pitch")).toBe("off");
  expect((await readProjectConfig(folder)).document).toEqual({ rules: { "rhythm/tie-pitch": "off" } });
});

it("preserves inherited config, detailed options, other rules and part overrides", async () => {
  const document = {
    extends: ["scorelint:default"],
    parts: { Flute: { rules: { "rhythm/tie-pitch": "error", "orchestral/clef": "warn" } } },
    rules: { "rhythm/tie-pitch": { options: { allowEnharmonic: false }, level: "warn" }, "pitch/range": "info" },
  };
  const { folder } = fakeFolder(JSON.stringify(document));
  const config = await readProjectConfig(folder);
  expect(projectRuleLevel(config, "rhythm/tie-pitch")).toBe("warning");
  expect(configuredRuleIds(config)).toContain("orchestral/clef");
  const changed = await saveRuleLevel(folder, config, "rhythm/tie-pitch", "error");
  expect(changed.document).toEqual({
    ...document,
    rules: { ...document.rules, "rhythm/tie-pitch": { options: { allowEnharmonic: false }, level: "error" } },
  });
  const reset = await saveRuleLevel(folder, changed, "rhythm/tie-pitch", "default");
  expect(reset.document).toEqual({
    ...document,
    rules: { ...document.rules, "rhythm/tie-pitch": { options: { allowEnharmonic: false } } },
  });
});

it("refuses to overwrite a config changed on disk and surfaces malformed config on reload", async () => {
  const { folder, replace, write } = fakeFolder("{}");
  const config = await readProjectConfig(folder);
  replace('{"rules": []}');
  await expect(saveRuleLevel(folder, config, "rhythm/tie-pitch", "off")).rejects.toThrow("changed on disk");
  await expect(readProjectConfig(folder)).rejects.toThrow("rules object");
  expect(write).not.toHaveBeenCalled();
});

it("retries an explicit default parent only if the binding rejects the extends field", () => {
  const rules = { "rhythm/beam-boundary": "error", "rhythm/strong-boundary": "error" };
  const source = JSON.stringify({ extends: ["scorelint:default"], rules });
  const unsupportedField = new Error(
    "invalid configuration: unknown field `extends`, expected one of `rules`, `parts`",
  );
  const modern = vi.fn((json: string) => json);
  expect(runWithDefaultPresetFallback(source, modern)).toBe(source);
  expect(modern).toHaveBeenCalledExactlyOnceWith(source);

  const legacy = vi.fn((json: string) => {
    if ("extends" in JSON.parse(json)) throw unsupportedField;
    return json;
  });
  expect(JSON.parse(runWithDefaultPresetFallback(source, legacy))).toEqual({ rules });
  expect(legacy.mock.calls).toEqual([[source], [JSON.stringify({ rules })]]);

  for (const overrides of [{ extends: ["./shared.json"] }, { preset: "none" }]) {
    const unsupported = JSON.stringify({ extends: ["scorelint:default"], rules, ...overrides });
    expect(() => runWithDefaultPresetFallback(unsupported, legacy)).toThrow(unsupportedField);
  }

  expect(() =>
    runWithDefaultPresetFallback(source, () => {
      throw new Error("invalid configuration: unknown rule");
    }),
  ).toThrow("unknown rule");
});
