/**
 * Shared mechanics for turning a JSON Schema's `$defs` into TypeScript wire
 * types: wrap the schemas as an OpenAPI 3.1 components block (OpenAPI 3.1
 * schemas are JSON Schema 2020-12), run openapi-typescript, and append
 * PascalCase aliases for every schema key. Each generator owns its banner,
 * wrapper title, root schema handling, and any side outputs.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type openapiTS from "openapi-typescript";
import type { astToString } from "openapi-typescript";

type JsonValue = string | number | boolean | null | JsonValue[] | { [k: string]: JsonValue };
export type JsonObject = { [k: string]: JsonValue };

/** Supplied by each generator entry script, which owns the openapi-typescript import. */
export interface OpenApiTypeScript {
  openapiTS: typeof openapiTS;
  astToString: typeof astToString;
}

interface SchemaTypesOutput {
  /** OpenAPI `info.title` for the wrapper document. */
  title: string;
  /** Schemas keyed by their generated names, with refs already rewritten. */
  schemas: JsonObject;
  /** Header lines written before the generated types. */
  banner: readonly string[];
  /** Comment line introducing the PascalCase alias section. */
  aliasComment: string;
  outPath: string;
}

export function readJsonSchema(path: string): JsonObject {
  return JSON.parse(readFileSync(path, "utf8")) as JsonObject;
}

/** Rewrite `#/$defs/foo` to `#/components/schemas/foo` throughout the schema tree. */
export function rewriteDefsRefs(node: JsonValue): JsonValue {
  if (Array.isArray(node)) return node.map(rewriteDefsRefs);
  if (node && typeof node === "object") {
    const out: JsonObject = {};
    for (const [k, v] of Object.entries(node)) {
      if (k === "$ref" && typeof v === "string" && v.startsWith("#/$defs/")) {
        out[k] = v.replace("#/$defs/", "#/components/schemas/");
      } else {
        out[k] = rewriteDefsRefs(v);
      }
    }
    return out;
  }
  return node;
}

export async function writeSchemaTypes(
  { openapiTS, astToString }: OpenApiTypeScript,
  output: SchemaTypesOutput,
): Promise<void> {
  const openapi = {
    openapi: "3.1.0",
    info: { title: output.title, version: "1.0.0" },
    paths: {},
    components: { schemas: output.schemas },
  };

  // The wrapped JSON Schema is untyped JSON until openapi-typescript validates it.
  const ast = await openapiTS(openapi as unknown as Parameters<typeof openapiTS>[0]);
  const ts = astToString(ast);

  // Aliases let consumers write `import type { SequenceContent }` instead of
  // `components["schemas"]["sequence-content"]`.
  const schemaKeys = Object.keys(output.schemas);
  const aliases = schemaKeys
    .map((key) => `export type ${toPascalCase(key)} = components["schemas"][${JSON.stringify(key)}];`)
    .join("\n");

  const aliasSection = [
    "",
    "// ─── PascalCase aliases ─────────────────────────────────────────────",
    output.aliasComment,
    aliases,
    "",
  ].join("\n");

  const final = [...output.banner, ""].join("\n") + ts + aliasSection;

  mkdirSync(dirname(output.outPath), { recursive: true });
  writeFileIfChanged(output.outPath, final);
  console.log(`Wrote ${output.outPath} (${final.split("\n").length} lines, ${schemaKeys.length} schemas)`);
}

/**
 * Skips identical writes: `pnpm lint` regenerates these files to check them, and rewriting
 * unchanged sources makes running dev servers hot-reload most of the app.
 */
export function writeFileIfChanged(path: string, content: string | Buffer): void {
  const next = typeof content === "string" ? Buffer.from(content) : content;
  if (existsSync(path) && readFileSync(path).equals(next)) return;
  writeFileSync(path, next);
}

function toPascalCase(s: string): string {
  // "sequence-content" → "SequenceContent"
  // "global-attrs" → "GlobalAttrs"
  // "1-letter" → "_1Letter" (avoid identifiers starting with a digit)
  const parts = s.split(/[-_/]/).filter(Boolean);
  let out = parts.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join("");
  if (/^\d/.test(out)) out = "_" + out;
  return out;
}
