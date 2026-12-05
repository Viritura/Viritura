import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

interface UpstreamExample {
  readonly slug: string;
  readonly documentPath: string;
}

const websiteRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const upstreamRepo = resolve(websiteRoot, "../..", process.env["MNX_REPO"] ?? "../mnx");
const upstreamRef = process.env["MNX_REF"] ?? "origin/main";
const upstreamCommit = execFileSync("git", ["-C", upstreamRepo, "rev-parse", `${upstreamRef}^{commit}`], {
  encoding: "utf8",
}).trim();
const fixturesRoot = resolve(websiteRoot, "../..", "mnx", "upstream");
const examplesRoot = resolve(fixturesRoot, "examples");

function upstreamFile(path: string): Buffer {
  return execFileSync("git", ["-C", upstreamRepo, "show", `${upstreamCommit}:${path}`]);
}

function sha256(source: Buffer): string {
  return createHash("sha256").update(source).digest("hex");
}

const catalogPath = "doctools/mnx-examples.json";
const catalog = JSON.parse(upstreamFile(catalogPath).toString("utf8")) as { examples: UpstreamExample[] };
const ids = new Set<string>();
const examples = catalog.examples.map((example) => {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(example.slug) || ids.has(example.slug)) {
    throw new Error(`Invalid or duplicate upstream example slug: ${example.slug}`);
  }
  if (!/^examples\/json\/[a-z0-9-]+\.json$/.test(example.documentPath)) {
    throw new Error(`Invalid upstream example path: ${example.documentPath}`);
  }
  ids.add(example.slug);
  const upstreamPath = `doctools/media/${example.documentPath}`;
  const source = upstreamFile(upstreamPath);
  JSON.parse(source.toString("utf8"));
  return { id: example.slug, filename: `${example.slug}.mnx`, upstreamPath, sha256: sha256(source), source };
});
if (examples.length === 0) throw new Error("Upstream MNX example catalog is empty");

const schemaPath = "docs/mnx-schema.json";
const schema = upstreamFile(schemaPath);
const schemaId: unknown = (JSON.parse(schema.toString("utf8")) as { $id?: unknown }).$id;
if (typeof schemaId !== "string") throw new Error("Upstream MNX schema is missing its string $id");

mkdirSync(examplesRoot, { recursive: true });
for (const example of examples) writeFileSync(resolve(examplesRoot, example.filename), example.source);
for (const filename of readdirSync(examplesRoot)) {
  if (filename.endsWith(".mnx") && !examples.some((example) => example.filename === filename)) {
    unlinkSync(resolve(examplesRoot, filename));
  }
}
writeFileSync(resolve(fixturesRoot, "mnx-schema.json"), schema);
writeFileSync(
  resolve(fixturesRoot, "upstream.json"),
  `${JSON.stringify(
    {
      upstreamRepository: "https://github.com/w3c-cg/mnx",
      upstreamCommit,
      catalogPath,
      schema: { upstreamPath: schemaPath, schemaId, sha256: sha256(schema) },
      examples: examples.map(({ id, filename, upstreamPath, sha256: checksum }) => ({
        id,
        filename,
        upstreamPath,
        sha256: checksum,
      })),
    },
    null,
    2,
  )}\n`,
);
console.log(`Synced ${examples.length} official MNX examples and their schema from ${upstreamCommit}.`);
