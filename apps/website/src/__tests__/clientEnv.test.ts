import { afterEach, describe, expect, it } from "vitest";
import { loadEnv } from "vite";
import config from "../../astro.config.mjs";

const ASSET_BASE = "https://assets.viritura.com";
const prefixes = config.vite?.envPrefix;

describe("website client environment", () => {
  afterEach(() => {
    delete process.env.VITE_VIRITURA_ASSET_BASE_URL;
    delete process.env.VITE_VIRITURA_SECRET_PROBE;
  });

  // Without this, production builds fetch the SoundFont from the site's own
  // origin, where the deploy removes the externalized file.
  it("exposes the asset host to production client code", () => {
    process.env.VITE_VIRITURA_ASSET_BASE_URL = ASSET_BASE;
    const env = loadEnv("production", import.meta.dirname, prefixes);
    expect(env.VITE_VIRITURA_ASSET_BASE_URL).toBe(ASSET_BASE);
  });

  it("does not expose other VITE_ variables", () => {
    process.env.VITE_VIRITURA_SECRET_PROBE = "secret";
    const env = loadEnv("production", import.meta.dirname, prefixes);
    expect(env).not.toHaveProperty("VITE_VIRITURA_SECRET_PROBE");
  });
});
