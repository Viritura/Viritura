import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { relative, resolve } from "node:path";

/** Routes whose WASM use is not marked in their HTML, including the homepage score demos. */
const wasmAppRoutes = new Set([
  "index.html",
  "mnx/index.html",
  "mnx/converter/index.html",
  "mnx/playground/index.html",
]);
const monacoRoutes = new Set(["mnx/converter/index.html", "mnx/playground/index.html"]);

/**
 * Guide score samples and interactive snippet hosts load the score engine
 * (WASM, plus its runtime font styles) and editor controls whose portaled
 * menus insert styles. Detect them in the built page instead of listing routes,
 * so a guide that gains one cannot ship with a policy that blocks it.
 */
const ENGINE_HOST_RE = /\sdata-doc-(?:score|embed)="/;

function hostsEngineContent(html: string): boolean {
  return ENGINE_HOST_RE.test(html);
}

function needsWasm(html: string, route: string): boolean {
  return wasmAppRoutes.has(route) || hostsEngineContent(html);
}

/** Monaco, editor controls, and the engine insert styles at runtime. */
function usesRuntimeStyles(html: string, route: string): boolean {
  return monacoRoutes.has(route) || route.startsWith("developers/") || hostsEngineContent(html);
}

/**
 * Hashes for the page's inline style elements, such as Astro's island rule.
 * Astro omits them while the source policy allows 'unsafe-inline', so they
 * must be added wherever that allowance is removed.
 */
function inlineStyleHashes(html: string): string[] {
  const hashes = [...html.matchAll(/<style(?:\s[^>]*)?>([\s\S]*?)<\/style>/gi)].map(
    ([, css = ""]) => `'sha256-${createHash("sha256").update(css).digest("base64")}'`,
  );
  return [...new Set(hashes)];
}

function removeSource(directive: string, source: string): string {
  return directive
    .split(/\s+/)
    .filter((token) => token !== source)
    .join(" ");
}

export function scopeContentSecurityPolicy(html: string, route: string): string {
  return html.replace(
    /(<meta\s+http-equiv="content-security-policy"\s+content=")([^"]+)(">)/i,
    (_, opening: string, policy: string, closing: string) => {
      const directives = policy.split(";").map((directive) => directive.trim());
      const scoped = directives.map((directive) => {
        if (directive.startsWith("script-src ") && !needsWasm(html, route)) {
          return removeSource(directive, "'wasm-unsafe-eval'");
        }
        if (directive.startsWith("style-src-elem ") && !usesRuntimeStyles(html, route)) {
          return [removeSource(directive, "'unsafe-inline'"), ...inlineStyleHashes(html)].join(" ");
        }
        return directive;
      });
      return `${opening}${scoped.join(";")}${closing}`;
    },
  );
}

export function scopeBuiltContentSecurityPolicies(distPath: string): void {
  const htmlFiles = readdirSync(distPath, { recursive: true, withFileTypes: true }).filter(
    (entry) => entry.isFile() && entry.name.endsWith(".html"),
  );
  for (const file of htmlFiles) {
    const path = resolve(file.parentPath, file.name);
    const route = relative(distPath, path).replaceAll("\\", "/");
    const html = readFileSync(path, "utf8");
    writeFileSync(path, scopeContentSecurityPolicy(html, route));
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  scopeBuiltContentSecurityPolicies(resolve(import.meta.dirname, "../dist"));
}
