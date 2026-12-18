import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { publishedExamples } from "../apps/website/src/routes/mnx-playground/publishedExamples";
import { canonicalSha256, type MnxSchemaSourceLock } from "./mnx-schema-provenance";
import {
  catalogPath,
  gitBlob,
  nativeSchemaPath,
  readExamples,
  readObject,
  repository,
  repoRoot,
  schemaPath,
  sha256,
  upstreamRoot,
  upstreamSource,
} from "./mnx-upgrade/upstream";

const { values } = parseArgs({ options: { ref: { type: "string" } } });
if (!values.ref || !/^[0-9a-f]{40}$/i.test(values.ref)) {
  throw new Error("Usage: pnpm mnx:sync --ref <full upstream commit SHA>");
}
const pnpm = process.env["npm_execpath"];
if (!pnpm) throw new Error("Run sync through pnpm mnx:sync");

const source = await upstreamSource(values.ref);
const [schema, examples] = await Promise.all([source.read(schemaPath), readExamples(source)]);
const schemaJson = readObject(schema, schemaPath);
const schemaId = schemaJson["$id"];
if (typeof schemaId !== "string") throw new Error("Upstream MNX schema is missing its string $id");
const lock: MnxSchemaSourceLock = {
  upstreamRepository: repository,
  upstreamCommit: source.commit,
  upstreamPath: schemaPath,
  upstreamBlob: gitBlob(schema),
  schemaId,
  canonicalSha256: canonicalSha256(schemaJson),
};

const examplesRoot = resolve(upstreamRoot, "examples");
mkdirSync(examplesRoot, { recursive: true });
const manifest = examples.map(({ id, filename, upstreamPath, bytes }) => {
  writeFileSync(resolve(examplesRoot, filename), bytes);
  return { id, filename, upstreamPath, sha256: sha256(bytes) };
});
const filenames = new Set(manifest.map((entry) => entry.filename));
for (const filename of readdirSync(examplesRoot)) {
  if (filename.endsWith(".mnx") && !filenames.has(filename)) unlinkSync(resolve(examplesRoot, filename));
}
writeFileSync(resolve(upstreamRoot, "mnx-schema.json"), schema);
writeFileSync(nativeSchemaPath, schema);
writeFileSync(resolve(dirname(nativeSchemaPath), "mnx-schema-source.json"), `${JSON.stringify(lock, null, 2)}\n`);
writeFileSync(
  resolve(upstreamRoot, "upstream.json"),
  `${JSON.stringify(
    {
      upstreamRepository: repository,
      upstreamCommit: source.commit,
      catalogPath,
      schema: { upstreamPath: schemaPath, schemaId, sha256: sha256(schema) },
      examples: manifest,
    },
    null,
    2,
  )}\n`,
);

for (const args of [
  ["--filter", "@viritura/format", "gen:raw"],
  ["--filter", "@viritura/format", "gen:raw-viritura"],
  ["--filter", "@viritura/format", "gen:validators"],
  ["gen:raw:rust"],
  ["--filter", "@viritura/editor", "gen:score-patches"],
]) {
  execFileSync(process.execPath, [pnpm, ...args], { cwd: repoRoot, stdio: "inherit" });
}
const published = new Set(publishedExamples.map((example) => example.id));
const missing = manifest.filter(({ id }) => !published.has(id)).map(({ id }) => id);
console.log(`Synced ${schemaId} and ${manifest.length} official examples from ${source.commit}.`);
console.log(`Upstream IDs missing from publishedExamples.ts: ${missing.join(", ") || "none"}`);
