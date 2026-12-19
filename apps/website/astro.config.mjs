import { defineConfig } from "astro/config";
import react from "@astrojs/react";
import sitemap from "@astrojs/sitemap";
import { containerWatchOptions } from "../../infra/dev/viteWatch.ts";
import { cssBuildOptions } from "../../scripts/cssBuild/index.ts";
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { resolve } from "node:path";
import { SITE_ORIGIN, sitemapRoutes } from "./src/seo/routeCatalog.ts";
import { DOC_PAGE_META } from "./src/routes/docs/docPageMeta.ts";
import { CLIENT_ENV_PREFIXES } from "./src/clientEnv.ts";

function externalizeLargeSoundfont() {
  return {
    name: "viritura-externalize-large-soundfont",
    closeBundle() {
      if (process.env.VIRITURA_EXTERNAL_SOUNDFONT !== "true") return;
      rmSync(resolve(import.meta.dirname, "dist/sounds/Shan-SGM-Pro-15.sf2"), { force: true });
    },
  };
}

/** Last commit timestamp for a repo-relative file, or `undefined` if git history isn't available. */
function gitLastModified(repoRelativePath) {
  try {
    const repoRoot = resolve(import.meta.dirname, "../..");
    const iso = execFileSync("git", ["log", "-1", "--format=%cI", "--", repoRelativePath], {
      cwd: repoRoot,
      encoding: "utf8",
    }).trim();
    return iso || undefined;
  } catch {
    return undefined;
  }
}

const containerHost = process.env.VIRITURA_CONTAINER_HOST;
const allowedSitemapUrls = new Set(
  sitemapRoutes.map((route) => new URL(route.canonicalPath, SITE_ORIGIN).href.replace(/\/$/, "")),
);
// Doc pages are single-source markdown files, so their last commit date is a
// meaningful `lastmod`. Other routes span multiple components/data sources,
// so we leave their `lastmod` unset rather than pick one arbitrary file.
const docLastModByUrl = new Map(
  DOC_PAGE_META.map((page) => [new URL(page.path, SITE_ORIGIN).href.replace(/\/$/, ""), gitLastModified(page.file)]),
);

export default defineConfig({
  site: SITE_ORIGIN,
  server: {
    port: 5180,
    host: containerHost ? true : undefined,
    open: !containerHost,
  },
  security: {
    csp: {
      directives: [
        "default-src 'self'",
        "worker-src 'self' blob:",
        "img-src 'self' data: blob: https://avatars.githubusercontent.com https://lh3.googleusercontent.com",
        "font-src 'self' data: https://fonts.gstatic.com",
        "media-src 'self' blob: https://assets.viritura.com",
        "connect-src 'self' https://api.viritura.com wss://api.viritura.com https://api.github.com https://assets.viritura.com",
        "base-uri 'self'",
        "form-action 'self' https://accounts.google.com https://github.com",
        "object-src 'none'",
        "upgrade-insecure-requests",
      ],
      scriptDirective: {
        resources: ["'self'", "'wasm-unsafe-eval'"],
      },
      styleDirective: {
        resources: [
          { resource: "'self'", kind: "element" },
          { resource: "https://fonts.googleapis.com", kind: "element" },
          { resource: "'unsafe-inline'", kind: "element" },
          { resource: "'unsafe-inline'", kind: "attribute" },
        ],
      },
    },
  },
  integrations: [
    react(),
    sitemap({
      customPages: [new URL("/mnx/examples/", SITE_ORIGIN).href],
      filter: (page) => allowedSitemapUrls.has(page.replace(/\/$/, "")),
      serialize(item) {
        const lastmod = docLastModByUrl.get(item.url.replace(/\/$/, ""));
        return lastmod ? { ...item, lastmod } : item;
      },
    }),
  ],
  vite: {
    envPrefix: CLIENT_ENV_PREFIXES,
    plugins: [externalizeLargeSoundfont()],
    oxc: { target: "es2022" },
    build: {
      ...cssBuildOptions,
      target: "es2022",
      sourcemap: false,
      cssCodeSplit: false,
    },
    optimizeDeps: {
      esbuildOptions: { target: "es2022" },
      // The docs workbench uses the workspace viewer and engine, while the
      // standalone tools use published versions of the same packages.
      exclude: [
        "@viritura/renderer",
        "@viritura/score-engine",
        "@viritura/score-viewer",
        "@viritura/score-viewer-react",
      ],
    },
    server: {
      strictPort: true,
      allowedHosts: containerHost ? [".localhost"] : undefined,
      hmr: containerHost ? { host: containerHost, clientPort: 80, protocol: "ws" } : undefined,
      watch: containerWatchOptions(containerHost),
    },
  },
});
