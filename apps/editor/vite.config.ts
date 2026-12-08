import { defineConfig, loadEnv } from "vite";
import { containerWatchOptions } from "../../infra/dev/viteWatch.ts";
import { cssBuildOptions } from "../../scripts/cssBuild";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import babel from "@rolldown/plugin-babel";
import { existsSync, readFileSync, statSync, rmSync } from "node:fs";
import path, { normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";
import { syncMnxFixtures, syncMnxSchema, syncMusxImporter, syncSharedAssets, syncSounds } from "./buildAssets.ts";
import { VitePWA } from "vite-plugin-pwa";
import { pwaOptions, createPwaOptions, validatePwaSoundfont } from "./pwa/index.ts";

syncSharedAssets();
syncSounds();
syncMusxImporter();
syncMnxSchema();
syncMnxFixtures();

const configDirectory = path.dirname(fileURLToPath(import.meta.url));
const pwaSoundfontPath = resolve(configDirectory, "../../packages/audio/assets/sounds/Shan-SGM-Pro-15.sf2");

function serveContainerPublicFiles(): Plugin {
  const publicRoot = resolve(configDirectory, "public");
  const contentTypes: Record<string, string> = {
    ".css": "text/css",
    ".gif": "image/gif",
    ".html": "text/html",
    ".jpeg": "image/jpeg",
    ".jpg": "image/jpeg",
    ".js": "text/javascript",
    ".json": "application/json",
    ".mnx": "application/json",
    ".mp3": "audio/mpeg",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".ttf": "font/ttf",
    ".wasm": "application/wasm",
    ".webp": "image/webp",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
  };

  return {
    name: "viritura-serve-container-public-files",
    configureServer(server) {
      if (!containerHost) return;

      server.middlewares.use((req, res, next) => {
        const requestPath = (req.url ?? "/").split("?")[0];
        let decodedPath: string;
        try {
          decodedPath = decodeURIComponent(requestPath);
        } catch {
          return next();
        }

        const target = normalize(resolve(publicRoot, `.${decodedPath}`));
        if (!target.startsWith(publicRoot + sep) && target !== publicRoot) {
          res.statusCode = 403;
          res.end("Forbidden");
          return;
        }

        let stat;
        try {
          stat = statSync(target);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === "ENOENT") {
            next();
            return;
          }
          next(error);
          return;
        }
        if (!stat.isFile()) {
          next();
          return;
        }

        const body = readFileSync(target);
        res.statusCode = 200;
        res.setHeader("Cache-Control", "no-cache");
        res.setHeader("Content-Length", String(body.byteLength));
        res.setHeader("Content-Type", contentTypes[path.extname(target).toLowerCase()] ?? "application/octet-stream");
        res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
        res.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
        res.end(body);
      });
    },
  };
}

function externalizeLargeSoundfont() {
  return {
    name: "viritura-externalize-large-soundfont",
    closeBundle() {
      if (process.env.VIRITURA_EXTERNAL_SOUNDFONT !== "true") return;
      rmSync(path.resolve(configDirectory, "dist/sounds/Shan-SGM-Pro-15.sf2"), { force: true });
    },
  };
}

// When run inside a per-worktree dev container (infra/dev), Traefik terminates
// the request at <role>.<slug>.localhost:80 and forwards to this server. The
// var's presence flips on proxy-aware settings; when unset (normal host runs)
// every server option below stays exactly as it was.
const containerHost = process.env.VIRITURA_CONTAINER_HOST;
const wasmAssetVersionPath = resolve(configDirectory, "public/wasm/asset-version.json");
const wasmAssetHash = existsSync(wasmAssetVersionPath)
  ? (JSON.parse(readFileSync(wasmAssetVersionPath, "utf8")) as { assetHash: string }).assetHash
  : "";

export default defineConfig(({ command, mode }) => ({
  cacheDir: process.env.VIRITURA_VITE_CACHE_DIR,
  define: {
    __VIRITURA_WASM_ASSET_HASH__: JSON.stringify(command === "build" ? wasmAssetHash : ""),
  },
  plugins: [
    serveContainerPublicFiles(),
    // Vite 8's plugin-react handles JSX + Fast Refresh via Oxc; the React
    // Compiler still runs through Babel, wired in with @rolldown/plugin-babel
    // and the plugin's own `reactCompilerPreset` (preconfigured filter).
    react(),
    babel({
      include: /[\\/](?:apps|packages)[\\/].*?[\\/]src[\\/].*\.(?:[jt]sx?|[cm][jt]s)(?:$|\?)/,
      presets: [reactCompilerPreset()],
    }),
    externalizeLargeSoundfont(),
    ...(command === "build" && process.env.VIRITURA_DESKTOP_BUILD !== "true"
      ? [
          {
            name: "viritura-validate-pwa-soundfont",
            apply: "build" as const,
            buildStart() {
              validatePwaSoundfont(pwaSoundfontPath);
            },
          },
        ]
      : []),
    VitePWA({
      ...(command === "build" && process.env.VIRITURA_DESKTOP_BUILD !== "true"
        ? createPwaOptions(loadEnv(mode, configDirectory, "VITE_").VITE_VIRITURA_ASSET_BASE_URL)
        : pwaOptions),
      disable: process.env.VIRITURA_DESKTOP_BUILD === "true",
    }),
  ],
  // The editor is served at its own origin (app.viritura.com in prod,
  // localhost:5173 in dev), so it always lives at the root path.
  base: "/",
  // esbuild/Oxc 0.28.x-era lowering refuses to down-level certain destructuring
  // patterns in our deps (Monaco, Radix, floating-ui) to Vite's default target.
  // An explicit modern target sidesteps the broken lowering — the editor already
  // requires a recent browser (WASM threads, SharedArrayBuffer, Canvas) so es2022
  // costs no real reach. (`oxc` is Vite 8's successor to the `esbuild` option.)
  oxc: { target: "es2022" },
  build: {
    ...cssBuildOptions,
    outDir: "dist",
    target: "es2022",
    sourcemap: false,
  },
  server: {
    port: 5173,
    strictPort: true,
    // No browser to open inside a container; open normally on the host.
    open: !containerHost,
    // In a container, listen on all interfaces, accept the *.localhost vhost,
    // and point HMR at Traefik's :80 so the websocket reaches this server.
    host: containerHost ? true : undefined,
    allowedHosts: containerHost ? [".localhost"] : undefined,
    hmr: containerHost ? { host: containerHost, clientPort: 80, protocol: "ws" } : undefined,
    // Polling, scoped. See infra/dev/viteWatch.ts -- unscoped polling starves
    // the dev server's event loop and slows every request, not just the watcher.
    watch: containerWatchOptions(containerHost),
    headers: {
      // Required for SharedArrayBuffer (WASM threading)
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    },
  },
  preview: {
    port: 3000,
    strictPort: true,
    host: containerHost ? true : undefined,
    allowedHosts: containerHost ? [".localhost"] : undefined,
    headers: {
      // Same cross-origin isolation as dev — the layout worker + SharedArrayBuffer
      // need these in the production preview too.
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    },
  },
  resolve: {
    alias: {
      // Resolve the WASM package
      "@viritura/engine-wasm": path.resolve(configDirectory, "../../engine/viritura-wasm"),
    },
  },
  optimizeDeps: {
    exclude: ["@viritura/engine-wasm"],
    include: ["spessasynth_core", "spessasynth_lib", "@viritura/playback > @audio/encode-mp3"],
    esbuildOptions: { target: "es2022" },
  },
}));
