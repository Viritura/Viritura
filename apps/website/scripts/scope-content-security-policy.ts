import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { relative, resolve } from "node:path";

const wasmRoutes = new Set([
  "docs/percussion-maps/index.html",
  "mnx/index.html",
  "mnx/mxl-converter/index.html",
  "mnx/playground/index.html",
]);
const monacoRoutes = new Set(["mnx/mxl-converter/index.html", "mnx/playground/index.html"]);
/** Guides embedding editor controls whose portaled menus insert styles at runtime. */
const editorControlGuides = new Set([
  "docs/chord-symbols/index.html",
  "docs/notation-and-editing/index.html",
  "docs/percussion-maps/index.html",
]);

/** Monaco and portaled editor controls insert styles at runtime. */
function usesRuntimeStyles(route: string): boolean {
  return monacoRoutes.has(route) || route.startsWith("developers/") || editorControlGuides.has(route);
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
        if (directive.startsWith("script-src ") && !wasmRoutes.has(route)) {
          return removeSource(directive, "'wasm-unsafe-eval'");
        }
        if (directive.startsWith("style-src-elem ") && !usesRuntimeStyles(route)) {
          return removeSource(directive, "'unsafe-inline'");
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
