import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { readScore, reportFailure, trackedCorpus } from "./mnx-upgrade/corpus";
import { extensionRows, extensionUsage } from "./mnx-upgrade/extensions";
import { nativeSchemaPath, readObject, repoRoot } from "./mnx-upgrade/upstream";

const paths = trackedCorpus();
const counts = new Map<string, number>();
for (const path of paths) {
  try {
    extensionUsage(readScore(path), counts);
  } catch (error) {
    reportFailure(path, [String(error)]);
    process.exitCode = 1;
  }
}
const extensionPath = resolve(repoRoot, "packages/format/schemas/viritura-extensions.json");
const rows = extensionRows(
  readObject(readFileSync(nativeSchemaPath), nativeSchemaPath),
  readObject(readFileSync(extensionPath), extensionPath),
  counts,
);
const cell = (text: string) => `\`${text.replaceAll("`", "&#96;").replaceAll("|", "&#124;").replace(/\s+/g, " ")}\``;
console.log("## MNX extension audit");
console.log(
  `\nCounts are occurrences of immediate \`_x.viritura\` keys across ${paths.length} tracked scores, summed across slots.`,
);
if (process.exitCode) console.log("\n**Incomplete:** at least one score could not be read.");
console.log("\nCandidates are name matches, not equivalence or migration recommendations.\n");
console.log("| Extension | Occurrences | Declaring schema slots | Native candidates |");
console.log("| --- | ---: | --- | --- |");
for (const row of rows) {
  console.log(
    `| ${cell(row.name)} | ${row.count} | ${row.slots.map(cell).join(", ") || "Not declared"} | ${row.candidates.map(cell).join(", ") || "None"} |`,
  );
}
