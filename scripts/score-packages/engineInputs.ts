import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ENGINE_INPUTS = [
  "engine",
  "packages/core",
  "packages/format",
  "packages/midi",
  "packages/renderer",
  "packages/score-engine",
  "assets/fonts",
  "scripts/build-wasm.ts",
  "scripts/build-score-engine-dist.ts",
  "scripts/build-npm-packages.ts",
  "scripts/score-packages",
  "patches",
  "package.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "tsconfig.json",
];

function git(root: string, args: string[], allowDifference = false): SpawnSyncReturns<string> {
  // Git hooks export repository-local variables that would override the supplied root.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")));
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8", env });
  if (result.error) throw result.error;
  if (result.status === 0 || (allowDifference && result.status === 1)) return result;
  throw new Error(`git ${args.join(" ")} failed: ${result.stderr.trim()}`);
}

export function engineInputsChanged(root: string): boolean {
  const tags = git(root, ["tag", "--list", "score-engine-v*", "--sort=-v:refname"]).stdout.trim();
  const latest = tags.split("\n").find((tag) => /^score-engine-v\d+\.\d+\.\d+$/.test(tag));
  if (!latest) return true;
  if (git(root, ["merge-base", "--is-ancestor", latest, "HEAD"], true).status === 1) {
    throw new Error(`Cannot publish an older or divergent deploy: ${latest} is not an ancestor of HEAD.`);
  }
  return git(root, ["diff", "--quiet", latest, "HEAD", "--", ...ENGINE_INPUTS], true).status === 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(engineInputsChanged(resolve(dirname(fileURLToPath(import.meta.url)), "../..")));
}
