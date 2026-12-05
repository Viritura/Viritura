import { readdirSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";

interface MnxFixture {
  name: string;
  path: string;
  timeout: number | undefined;
}

const repoRoot = resolve(__dirname, "..", "..", "..", "..");
export const notationFixturesDir = resolve(repoRoot, "mnx", "fixtures", "notation");
const upstreamExamplesDir = resolve(repoRoot, "mnx", "upstream", "examples");
const integrationFixturesDir = resolve(repoRoot, "mnx", "fixtures", "integration");
const scoresDir = resolve(repoRoot, "mnx", "scores");

// Large orchestral fixtures (such as the 8 MB Rhapsody in Blue) can exceed 15s
// when round-tripping under full-workspace parallel CI load.
export function corpusTimeout(size: number): number | undefined {
  return size >= 1_000_000 ? 30_000 : undefined;
}

export function corpusFixture(path: string, name = basename(path)): MnxFixture {
  return { name, path, timeout: corpusTimeout(statSync(path).size) };
}

function listMnxFixtures(directory: string): MnxFixture[] {
  return readdirSync(directory)
    .filter((name) => name.endsWith(".mnx"))
    .sort()
    .map((name) => corpusFixture(join(directory, name)));
}

export const upstreamMnxFixtures = listMnxFixtures(upstreamExamplesDir).map((file) => ({
  ...file,
  name: `upstream/${file.name}`,
}));

export const mnxFixtures = [
  ...listMnxFixtures(notationFixturesDir).map((file) => ({ ...file, name: `fixtures/${file.name}` })),
  ...listMnxFixtures(integrationFixturesDir).map((file) => ({ ...file, name: `integration/${file.name}` })),
  ...listMnxFixtures(scoresDir).map((file) => ({ ...file, name: `scores/${file.name}` })),
];
