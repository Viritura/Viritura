import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { canonicalJson, isJsonObject, parseJson, type JsonObject } from "../mnx-schema-provenance";

export const repoRoot = resolve(import.meta.dirname, "../..");
export const repository = "https://github.com/w3c-cg/mnx";
export const schemaPath = "docs/mnx-schema.json";
export const catalogPath = "doctools/mnx-examples.json";
export const upstreamRoot = resolve(repoRoot, "mnx/upstream");
export const nativeSchemaPath = resolve(repoRoot, "packages/format/schemas/mnx-schema.json");

export interface UpstreamSource {
  commit: string;
  read(path: string): Promise<Buffer>;
}

export function sha256(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function gitBlob(bytes: Buffer): string {
  return createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
}

export function readObject(bytes: Buffer, path: string): JsonObject {
  const json = parseJson(bytes.toString("utf8"), path);
  if (!isJsonObject(json)) throw new Error(`${path} must contain a JSON object`);
  return json;
}

async function download(url: string): Promise<Buffer> {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`Upstream request failed (${response.status}): ${url}`);
  return Buffer.from(await response.arrayBuffer());
}

export async function upstreamSource(ref: string): Promise<UpstreamSource> {
  if (!ref || ref.startsWith("-")) throw new Error(`Invalid upstream ref: ${ref}`);
  const localRepo = process.env["MNX_REPO"];
  if (localRepo) {
    const cwd = resolve(repoRoot, localRepo);
    const commit = execFileSync("git", ["rev-parse", "--verify", `${ref}^{commit}`], {
      cwd,
      encoding: "utf8",
    }).trim();
    return {
      commit,
      read: (path) => Promise.resolve(execFileSync("git", ["show", `${commit}:${path}`], { cwd })),
    };
  }
  const commit = /^[0-9a-f]{40}$/i.test(ref)
    ? ref.toLowerCase()
    : readObject(
        await download(`https://api.github.com/repos/w3c-cg/mnx/commits/${encodeURIComponent(ref)}`),
        `upstream ref ${ref}`,
      )["sha"];
  if (typeof commit !== "string" || !/^[0-9a-f]{40}$/.test(commit)) {
    throw new Error(`Could not resolve upstream ref: ${ref}`);
  }
  return {
    commit,
    read: (path) => download(`https://raw.githubusercontent.com/w3c-cg/mnx/${commit}/${path}`),
  };
}

interface CatalogExample {
  id: string;
  filename: string;
  upstreamPath: string;
  catalogEntry: string;
}

export function parseCatalog(bytes: Buffer): CatalogExample[] {
  const entries = readObject(bytes, catalogPath)["examples"];
  if (!Array.isArray(entries) || entries.length === 0) throw new Error("Missing upstream MNX examples");
  const ids = new Set<string>();
  return entries.map((entry) => {
    if (!isJsonObject(entry)) throw new Error("Invalid upstream MNX example entry");
    const { slug, documentPath } = entry;
    if (typeof slug !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || ids.has(slug)) {
      throw new Error(`Invalid or duplicate upstream example slug: ${String(slug)}`);
    }
    if (typeof documentPath !== "string" || !/^examples\/json\/[a-z0-9-]+\.json$/.test(documentPath)) {
      throw new Error(`Invalid upstream example path for ${slug}`);
    }
    ids.add(slug);
    return {
      id: slug,
      filename: `${slug}.mnx`,
      upstreamPath: `doctools/media/${documentPath}`,
      catalogEntry: canonicalJson(entry),
    };
  });
}

export async function readExamples(source: UpstreamSource) {
  const catalog = parseCatalog(await source.read(catalogPath));
  const examples = [];
  for (let index = 0; index < catalog.length; index += 8) {
    examples.push(
      ...(await Promise.all(
        catalog.slice(index, index + 8).map(async (example) => {
          const bytes = await source.read(example.upstreamPath);
          const document = readObject(bytes, example.upstreamPath);
          return { ...example, bytes, document };
        }),
      )),
    );
  }
  return examples;
}
