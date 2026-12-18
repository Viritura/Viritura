import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { canonicalJson, type JsonValue } from "./mnx-schema-provenance";
import { diffSchemas } from "./mnx-upgrade/schema";
import {
  catalogPath,
  parseCatalog,
  readExamples,
  readObject,
  schemaPath,
  upstreamRoot,
  upstreamSource,
} from "./mnx-upgrade/upstream";

const { values } = parseArgs({ options: { ref: { type: "string" }, json: { type: "boolean" } } });
if (!values.ref) throw new Error("Usage: pnpm mnx:upgrade:diff --ref <commit-or-ref> [--json]");
const pin = readObject(readFileSync(resolve(upstreamRoot, "upstream.json")), "upstream.json")["upstreamCommit"];
if (typeof pin !== "string") throw new Error("Missing pinned upstream commit in upstream.json");
const beforeSchema = readObject(readFileSync(resolve(upstreamRoot, "mnx-schema.json")), "pinned MNX schema");
const [pinned, target] = await Promise.all([upstreamSource(pin), upstreamSource(values.ref)]);
const [beforeCatalog, afterSchemaBytes, afterExamples] = await Promise.all([
  pinned.read(catalogPath).then(parseCatalog),
  target.read(schemaPath),
  readExamples(target),
]);
const afterSchema = readObject(afterSchemaBytes, schemaPath);
const beforeById = new Map(beforeCatalog.map((entry) => [entry.id, entry]));
const afterIds = new Set(afterExamples.map(({ id }) => id));
const examples = {
  added: afterExamples
    .filter(({ id }) => !beforeById.has(id))
    .map(({ id }) => id)
    .sort(),
  removed: beforeCatalog
    .filter(({ id }) => !afterIds.has(id))
    .map(({ id }) => id)
    .sort(),
  changed: afterExamples
    .flatMap((entry) => {
      const previous = beforeById.get(entry.id);
      if (!previous) return [];
      const previousDocument = readObject(
        readFileSync(resolve(upstreamRoot, "examples", previous.filename)),
        previous.filename,
      );
      const catalog = entry.catalogEntry !== previous.catalogEntry;
      const document = canonicalJson(entry.document) !== canonicalJson(previousDocument);
      return catalog || document ? [{ id: entry.id, catalog, document }] : [];
    })
    .sort((a, b) => a.id.localeCompare(b.id)),
};
const schema = diffSchemas(beforeSchema, afterSchema);
const before = { commit: pin, schemaId: beforeSchema["$id"] };
const after = { commit: target.commit, schemaId: afterSchema["$id"] };

function code(value: JsonValue | undefined): string {
  const text = (typeof value === "string" ? value : (JSON.stringify(value) ?? "")).replaceAll(/\r?\n/g, " ");
  const fence = "`".repeat(1 + Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length)));
  const padding = /^[` ]|[` ]$/.test(text) ? " " : "";
  return `${fence}${padding}${text}${padding}${fence}`;
}

function changes(title: string, added: JsonValue[], removed: JsonValue[]): string[] {
  return [
    ...(added.length ? [`- ${title} added: ${added.map(code).join(", ")}`] : []),
    ...(removed.length ? [`- ${title} removed: ${removed.map(code).join(", ")}`] : []),
  ];
}

const schemaLines = [
  ...schema.definitions.flatMap(({ path, added, removed, renameCandidates }) => [
    ...changes(`Definitions at ${code(path)}`, added, removed),
    ...renameCandidates.map(({ from, to }) => `- Possible rename at ${code(path)}: ${code(from)} → ${code(to)}`),
  ]),
  ...schema.properties.flatMap(({ path, added, removed }) => changes(`Properties at ${code(path)}`, added, removed)),
  ...schema.retyped.map((change) => `- Retyped ${code(change.path)}: ${code(change.before)} → ${code(change.after)}`),
  ...schema.enums.flatMap(({ path, added, removed }) => changes(`Enum values at ${code(path)}`, added, removed)),
  ...schema.required.flatMap(({ path, added, removed }) => changes(`Required fields at ${code(path)}`, added, removed)),
];
const lines = [
  "### Upstream MNX change map",
  "",
  `${code(before.schemaId)} (${code(before.commit)}) → ${code(after.schemaId)} (${code(after.commit)})`,
  "",
  ...(schemaLines.length ? schemaLines : ["- No structural schema changes detected."]),
  ...changes("Upstream examples", examples.added, examples.removed),
  ...examples.changed.map(({ id, catalog, document }) => {
    const fields = [catalog && "catalog", document && "document"].filter(Boolean);
    return `- Upstream example changed: ${code(id)} (${fields.join(" and ")})`;
  }),
];
console.log(values.json ? JSON.stringify({ before, after, schema, examples }, null, 2) : lines.join("\n"));
