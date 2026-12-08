import type { VitePWAOptions } from "vite-plugin-pwa";
import { readFileSync } from "node:fs";

export function validatePwaSoundfont(soundfontPath: string): void {
  const soundfont = readFileSync(soundfontPath);
  if (soundfont.toString("ascii", 0, 4) !== "RIFF" || soundfont.toString("ascii", 8, 12) !== "sfbk") {
    throw new Error("PWA playback caching requires the real bundled SF2. Run git lfs pull and rebuild.");
  }
}

export const pwaOptions: Partial<VitePWAOptions> = {
  registerType: "prompt",
  injectRegister: false,
  manifest: {
    id: "/",
    name: "Viritura",
    short_name: "Viritura",
    description: "Compose, engrave, and edit music notation.",
    lang: "en",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#215e4e",
    theme_color: "#215e4e",
    icons: [
      { src: "/pwa-icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/pwa-icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/pwa-icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    file_handlers: [
      {
        action: "/?open-file=1",
        accept: { "application/json": [".mnx"] },
        launch_type: "multiple-clients",
      },
    ],
    launch_handler: { client_mode: "navigate-new" },
  },
  workbox: {
    cleanupOutdatedCaches: true,
    clientsClaim: true,
    skipWaiting: false,
    importScripts: ["/pwa-update.js"],
    navigateFallback: "index.html",
    // Never serve the editor HTML in place of an asset or an API response.
    navigateFallbackDenylist: [/^\/(?:api|assets|wasm|fonts|sounds|denigma|scores|pwa-icons)(?:\/|$)/],
    globPatterns: [
      "index.html",
      "assets/**/*.{js,css,wasm,woff,woff2,ttf,otf}",
      // Production main-thread and layout-worker initialization share these hash-named assets.
      "wasm/viritura_wasm.*.js",
      "wasm/viritura_wasm_bg.*.wasm",
      "fonts/*.{otf,ttf,json}",
      "sounds/**/*.{js,wav}",
      "scores/*.mnx",
      "pwa-icons/*.png",
      "*.svg",
      "mnx-schema.json",
    ],
    // Engraving WASM and bundled editor chunks exceed Workbox's 2 MiB default.
    maximumFileSizeToCacheInBytes: 32 * 1024 * 1024,
    // Account/API traffic and user documents are not cached.
    runtimeCaching: [],
  },
  devOptions: { enabled: false },
};

export function createPwaOptions(assetBaseUrl?: string): Partial<VitePWAOptions> {
  const base = assetBaseUrl?.trim().replace(/\/+$/, "");
  return {
    ...pwaOptions,
    workbox: {
      ...pwaOptions.workbox,
      // The optional 119 MiB library must not make shell installation depend on the CDN or its storage quota.
      runtimeCaching: [
        {
          urlPattern: new RegExp(
            `^${base ? base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : "https?://[^/]+"}/sounds/Shan-SGM-Pro-15\\.sf2$`,
          ),
          handler: async ({ request }) => {
            // Workbox serializes this function, so the cache name cannot reference an imported constant.
            const downloaded = await caches.match(request, { cacheName: "viritura-playback-v1" });
            return downloaded ?? fetch(request);
          },
        },
      ],
    },
  };
}
