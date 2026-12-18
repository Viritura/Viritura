/**
 * Environment variables Vite may inline into the website's client bundle.
 * Astro exposes only `PUBLIC_` by default. The shared playback package reads
 * the asset host from `VITE_VIRITURA_ASSET_BASE_URL`, so expose that exact
 * name rather than the whole `VITE_` prefix, which could leak other values.
 */
export const CLIENT_ENV_PREFIXES = ["PUBLIC_", "VITE_VIRITURA_ASSET_BASE_URL"];
