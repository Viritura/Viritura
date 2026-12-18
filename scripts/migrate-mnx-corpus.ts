import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { format, resolveConfig } from "prettier";
import { canonicalJson, parseJson, type JsonValue } from "./mnx-schema-provenance";
import {
  compactScoreReplacement,
  corpusValidator,
  readScoreText,
  reportFailure,
  trackedCorpus,
} from "./mnx-upgrade/corpus";
import { repoRoot } from "./mnx-upgrade/upstream";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { "dry-run": { type: "boolean" } },
});
if (positionals.length !== 1 || !positionals[0]) {
  throw new Error("Usage: pnpm mnx:corpus:migrate <transform-module> [--dry-run]");
}
const module = (await import(pathToFileURL(resolve(positionals[0])).href)) as {
  transform?: (score: JsonValue, path: string) => unknown;
};
if (typeof module.transform !== "function") throw new Error("The module must export a named transform function");
const { transform } = module;
const validate = corpusValidator();
const paths = trackedCorpus();
const changes = new Map<string, string>();
let failures = 0;
for (const path of paths) {
  try {
    const original = readScoreText(path);
    const score = parseJson(original, path);
    const before = canonicalJson(score);
    const result = await transform(score, path);
    const serialized = JSON.stringify(result);
    if (serialized === undefined) throw new Error("transform must return a JSON document");
    const migrated = parseJson(serialized, path);
    const errors = validate(migrated);
    if (errors.length > 0) {
      reportFailure(path, errors);
      failures++;
      continue;
    }
    if (before === canonicalJson(migrated)) continue;
    if (path.startsWith("mnx/upstream/examples/")) {
      throw new Error("Official upstream examples must remain byte-for-byte copies; use pnpm mnx:sync");
    }
    const filepath = resolve(repoRoot, path);
    const options = await resolveConfig(filepath);
    changes.set(
      path,
      compactScoreReplacement(original, serialized) ??
        (await format(serialized, { ...options, filepath, parser: "json" })),
    );
    console.log(`${values["dry-run"] ? "Would change" : "Prepared"}: ${path}`);
  } catch (error) {
    failures++;
    reportFailure(path, [String(error)]);
  }
}
if (failures === 0 && !values["dry-run"]) {
  for (const [path, content] of changes) writeFileSync(resolve(repoRoot, path), content);
}
console.log(
  `Checked ${paths.length} files; ${changes.size} ${values["dry-run"] || failures ? "would change" : "changed"}; ${failures} failed.`,
);
if (failures) {
  console.error("No files written.");
  process.exitCode = 1;
}
