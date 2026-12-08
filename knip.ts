import type { KnipConfig } from "knip";

// Extract `import ... from "..."` statements from MDX so knip can follow them.
const mdxCompiler = (text: string): string =>
  (text.match(/^\s*import\s[\s\S]+?from\s+['"][^'"]+['"];?/gm) ?? []).join("\n");

const sourceProject = [
  "src/**/*.{ts,tsx,mdx}!",
  "!src/**/*.{test,spec,bench,stories}.{ts,tsx}!",
  "!src/**/{__tests__,__mocks__,stories}/**!",
];

const config: KnipConfig = {
  // Generated files: the codegen produces the full schema-derived type
  // universe, but only a subset is consumed at any given time. Excluding
  // them stops ~530 "unused export" / "unused exported type" reports
  // (raw.ts: ~273 types + raw-viritura.ts; wasmTypes.ts: full draw IR;
  // wasm-bindgen output for the WASM bridge).
  ignore: [
    "packages/format/src/mnx/generated/**",
    "packages/renderer/src/wasmTypes.ts",
    "engine/viritura-wasm/pkg-browser/**",
    // Copied into a temporary npm project by scripts/verify-npm-packages.ts, where it imports the packed tarballs.
    "scripts/score-packages/consumer-fixture/**",
  ],
  // `wasm-pack` is invoked from `pnpm wasm:build` (rust toolchain installs it
  // out-of-band); it isn't an npm devDependency by design.
  ignoreBinaries: [
    "wasm-pack",
    // Binaryen's optimizer; build-wasm.ts records the PATH copy wasm-pack prefers.
    "wasm-opt",
    // .NET is installed by the platform/SDK rather than npm.
    "dotnet",
  ],
  ignoreDependencies: [
    // `import { Buffer } from "buffer"` in apps/editor/src/main.tsx
    // is the npm `buffer` polyfill standing in for the Node builtin so
    // isomorphic-git can find a global `Buffer` in the browser. Knip sees
    // the bare specifier and assumes Node's builtin, so it doesn't credit
    // the npm package.
    "buffer",
  ],
  workspaces: {
    ".": {
      entry: ["scripts/*.{mjs,ts}", "build-site.ts", "deploy.ts"],
      project: ["*.{mjs,ts}", "scripts/**/*.{mjs,ts}"],
    },
    "apps/editor": {
      entry: [
        "index.html!",
        "buildAssets.ts",
        "src/stories/**/*.stories.@(ts|tsx)",
        ".storybook/*.@(ts|tsx)",
        ".storybook-mnx/*.@(ts|tsx)",
        "scripts/*.ts",
        // Standalone Node profiling script, run manually via `tsx` (see
        // docs/setup/wasm-flame-chart.md). Not imported anywhere by design.
        "src/__tests__/profile-rhapsody.ts",
        // Instrument-profile / FX-chain surface: the barrel is the module's
        // public API but nothing in the editor consumes it yet, so knip sees
        // every export as unused. Treating the barrel as an entry point keeps
        // the API declared while the UI that will call it is still in flight.
        "src/instrumentProfiles/index.ts",
      ],
      project: ["buildAssets.ts", "pwa/**/*.ts", ".storybook-mnx/**/*.ts", "scripts/**/*.ts", ...sourceProject],
    },
    "packages/ui": {
      entry: ["src/index.ts!", "src/**/*.stories.@(ts|tsx)", "src/**/*.mdx", ".storybook/*.@(ts|tsx)"],
      project: sourceProject,
    },
    "apps/vscode-mnx-viewer": {
      // The extension host lives under src/; the webview lives under webview/
      // and is bundled by a separate Vite build.
      entry: ["src/extension.ts!", "webview/viewer.tsx!", "scripts/*.ts"],
      project: [...sourceProject, "webview/**/*.{ts,tsx}!"],
      // scripts/prepare-assets.ts stages the engine's WASM and fonts by
      // resolving its package directory, which knip cannot see as an import.
      ignoreDependencies: ["@viritura/score-engine"],
    },
    "apps/server-ui": {
      entry: ["src/main.tsx!"],
      project: sourceProject,
      // Knip 6.44 marks Vite's library entry as development-only, overriding
      // the production entry above. This app has one explicit entry and no aliases.
      vite: false,
    },
    "apps/website": {
      entry: ["src/main.tsx!", "src/entry-static.tsx!"],
      project: ["scripts/**/*.ts", ...sourceProject],
    },
    "packages/score-viewer-react": {
      // `vite-env.d.ts` references `vite/client` types; vite itself is the
      // build tool (declared upstream) so just include the env file as entry.
      entry: ["src/index.ts!", "src/vite-env.d.ts!"],
      project: sourceProject,
    },
    "packages/*": {
      // Mark package barrels as production roots; package metadata supplies
      // additional exports. Deployable applications are explicit above.
      entry: ["src/index.ts!"],
      project: sourceProject,
    },
  },
  compilers: {
    mdx: mdxCompiler,
  },
};

export default config;
