#!/usr/bin/env node
/**
 * Generate Raw MNX TypeScript types from mnx-schema.json.
 *
 * Strategy: wrap the MNX JSON Schema (Draft 2020-12) as an OpenAPI 3.1
 * components.schemas block — OpenAPI 3.1 schemas ARE JSON Schema 2020-12 —
 * then feed it to openapi-typescript. The OpenAPI wrapper gives us:
 *   - Proper discriminated unions from `oneOf` + `const` (kept as `A | B | C`)
 *   - Recursion handling via `components["schemas"][...]` indirection
 *   - allOf+$ref extension pattern handled via TS intersection (`A & B`)
 *   - Required vs optional preserved from the schema
 *   - No `[k: string]: unknown` index signatures
 *
 * Output: packages/core/src/raw/raw.ts containing the openapi-typescript
 * output plus auto-generated PascalCase aliases for ergonomic consumption.
 * Raw types live in @viritura/core because the decoded model derives from
 * them; format would create a dependency cycle if it owned them.
 *
 * To regenerate:  pnpm gen:raw
 * To verify in CI: pnpm gen:raw:check  (fails if generated file is stale)
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import openapiTS, { astToString } from "openapi-typescript";
import {
  readJsonSchema,
  rewriteDefsRefs,
  writeFileIfChanged,
  writeSchemaTypes,
  type JsonObject,
} from "./schemaTypeCodegen";

const here = import.meta.dirname;
const schemaPath = resolve(here, "../schemas/mnx-schema.json");
const outPath = resolve(here, "../../core/src/raw/raw.ts");
const schemaCopyPath = resolve(here, "../../core/src/raw/mnx-schema.json");

const schema = readJsonSchema(schemaPath);

const defs = rewriteDefsRefs((schema.$defs as JsonObject) ?? {}) as JsonObject;
const root = rewriteDefsRefs({ ...schema }) as JsonObject;
delete root.$defs;
delete root.$schema;
delete root.$id;

// Root type name (the schema's top-level shape). We use a fixed name rather
// than deriving from schema.title so renames in the spec don't churn the API.
const rootName = "MnxDocument";

await writeSchemaTypes(
  { openapiTS, astToString },
  {
    title: "MNX (auto-wrapped for codegen)",
    schemas: { [rootName]: root, ...defs },
    banner: [
      "/* eslint-disable -- auto-generated; edit mnx-schema.json + run pnpm gen:raw */",
      "// AUTO-GENERATED FROM packages/format/schemas/mnx-schema.json — DO NOT EDIT BY HAND.",
      "// Regenerate with:  pnpm --filter @viritura/format gen:raw",
      "// These are wire-shape types (1:1 with the MNX JSON schema). Use promote.ts",
      "// to convert to the decoded Score model in @viritura/core.",
    ],
    aliasComment: "// Auto-generated convenience aliases for every $def in mnx-schema.json.",
    outPath,
  },
);

// Also copy the source schema next to the generated types so the runtime
// validator (src/mnx/validator.ts) can import it without reaching outside
// the format package. The two artifacts are derived from the same source
// (packages/format/schemas/mnx-schema.json) and stay in lock-step via
// `pnpm gen:raw`.
writeFileIfChanged(schemaCopyPath, readFileSync(schemaPath));
console.log(`Copied ${schemaPath} → ${schemaCopyPath}`);
