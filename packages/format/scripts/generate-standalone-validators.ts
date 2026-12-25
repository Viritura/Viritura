#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import Ajv2020 from "ajv/dist/2020";
import standaloneCode from "ajv/dist/standalone";
import addFormats from "ajv-formats";
import { writeFileIfChanged } from "./schemaTypeCodegen";

interface JsonSchema {
  $id: string;
}

const extensionDefinitions = [
  "root-extensions",
  "measure-global-extensions",
  "time-extensions",
  "key-extensions",
  "tempo-extensions",
  "swing",
  "gradual-tempo",
  "part-extensions",
  "performer-extensions",
  "kit-component-extensions",
  "part-measure-extensions",
  "tuplet-extensions",
  "positioned-staff-config-extensions",
  "dynamic-group-extensions",
  "full-measure-rest-extensions",
  "event-extensions",
  "fermata-extensions",
  "event-markings-extensions",
  "note-extensions",
  "notehead-extensions",
  "slur-extensions",
  "system-layout-extensions",
  "layout-staff-extensions",
  "layout-group-extensions",
  "score-extensions",
  "text-frame",
  "system-text",
  "staff-text-frame-presentation",
  "text-frame-page-position",
  "positioned-text-extensions",
  "text-chunk-extensions",
] as const;

const here = import.meta.dirname;
const mnxSchema = JSON.parse(readFileSync(resolve(here, "../schemas/mnx-schema.json"), "utf8")) as JsonSchema;
const extensionsSchema = JSON.parse(
  readFileSync(resolve(here, "../schemas/viritura-extensions.json"), "utf8"),
) as JsonSchema;
const mnxSchemaVersion = mnxSchema.$id.match(/\/version\/(\d+)$/)?.[1];
if (!mnxSchemaVersion) {
  throw new Error(`MNX schema ID does not declare a numeric version: ${mnxSchema.$id}`);
}
const outputPath = resolve(here, "../src/mnx/standaloneValidators.ts");

const ajv = new Ajv2020({
  strict: false,
  allErrors: true,
  code: { esm: true, source: true },
});
addFormats(ajv);
ajv.addSchema(mnxSchema);
ajv.addSchema(extensionsSchema);

const schemaRefs: Record<string, string> = { mnxDocument: mnxSchema.$id };
for (const [name, definition] of Object.entries({
  mnxEvent: "event",
  mnxGrace: "grace",
  mnxTuplet: "tuplet",
  mnxSpace: "space",
  mnxTremolo: "multi-note-tremolo",
})) {
  schemaRefs[name] = `${mnxSchema.$id}#/$defs/${definition}`;
}
for (const definition of extensionDefinitions) {
  const exportName = definition.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
  schemaRefs[exportName] = `${extensionsSchema.$id}#/$defs/${definition}`;
}

const generated = standaloneCode(ajv, schemaRefs);
// AJV's CommonJS helper is either unwrapped by the bundler or exposed as
// { default: fn } by native ESM interop. Preserve the callable in both cases.
const esmGenerated = generated.replace(
  /const (\w+) = require\("ajv\/dist\/runtime\/(ucs2length|equal)"\)\.default;/g,
  'import $1Module from "ajv/dist/runtime/$2.js";' +
    'const $1 = typeof $1Module === "function" ? $1Module : $1Module.default;',
);
if (esmGenerated === generated || esmGenerated.includes("require(")) {
  throw new Error("AJV standalone output contains unexpected runtime helpers or omits the Unicode-length helper.");
}

const banner = [
  "/* eslint-disable -- auto-generated standalone schema validators */",
  "// @ts-nocheck",
  "// AUTO-GENERATED FROM packages/format/schemas/*.json — DO NOT EDIT BY HAND.",
  "// Regenerate with: pnpm --filter @viritura/format gen:validators",
  "",
  `export const MNX_SCHEMA_VERSION = ${mnxSchemaVersion};`,
  "",
].join("\n");
writeFileIfChanged(outputPath, banner + esmGenerated);
console.log(`Wrote ${outputPath}`);
