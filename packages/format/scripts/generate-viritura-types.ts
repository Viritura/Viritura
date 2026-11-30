#!/usr/bin/env node
/**
 * Generate TypeScript types for the Viritura vendor extension schema
 * (`packages/format/schemas/viritura-extensions.json`).
 *
 * Mirrors `generate-raw-types.ts` (which targets `mnx-schema.json`) so that
 * the TS wire layer for `_x.viritura` payloads has the same compile-time
 * coverage as the Rust side (`engine/viritura-engine/src/raw_viritura.rs`,
 * codegen'd by `engine/viritura-codegen`).
 *
 * Output: `packages/core/src/raw/raw-viritura.ts` containing the
 * openapi-typescript output plus PascalCase aliases for every `$def`.
 * Lives in @viritura/core for the same reason as raw.ts — see that file.
 *
 * To regenerate:    pnpm gen:raw-viritura
 * To verify in CI:  pnpm gen:raw-viritura:check
 */
import { resolve } from "node:path";
import openapiTS, { astToString } from "openapi-typescript";
import { readJsonSchema, rewriteDefsRefs, writeSchemaTypes, type JsonObject } from "./schemaTypeCodegen";

const here = import.meta.dirname;
const schemaPath = resolve(here, "../schemas/viritura-extensions.json");
const outPath = resolve(here, "../../core/src/raw/raw-viritura.ts");

const schema = readJsonSchema(schemaPath);

await writeSchemaTypes(
  { openapiTS, astToString },
  {
    title: "Viritura MNX Vendor Extensions (auto-wrapped for codegen)",
    schemas: rewriteDefsRefs((schema.$defs as JsonObject) ?? {}) as JsonObject,
    banner: [
      "/* eslint-disable -- auto-generated; edit viritura-extensions.json + run pnpm gen:raw-viritura */",
      "// AUTO-GENERATED FROM packages/format/schemas/viritura-extensions.json — DO NOT EDIT BY HAND.",
      "// Regenerate with:  pnpm --filter @viritura/format gen:raw-viritura",
      "// These are wire-shape types for `_x.viritura` payloads (1:1 with the",
      "// extensions schema). The Rust counterpart lives at",
      "// engine/viritura-engine/src/raw_viritura.rs.",
    ],
    aliasComment: "// Auto-generated convenience aliases for every $def in viritura-extensions.json.",
    outPath,
  },
);
