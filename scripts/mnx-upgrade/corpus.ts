import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { parseJson } from "../mnx-schema-provenance";
import { nativeSchemaPath, readObject, repoRoot } from "./upstream";

export function isCorpusPath(path: string): boolean {
  return path.endsWith(".mnx") && !/^mnx\/fixtures\/(?:.*\/)?invalid\//.test(path);
}

export function trackedCorpus(): string[] {
  return execFileSync("git", ["ls-files", "-z", "--", "*.mnx"], { cwd: repoRoot, encoding: "utf8" })
    .split("\0")
    .filter(isCorpusPath);
}

export function readScore(path: string) {
  return parseJson(readScoreText(path), path);
}

export function readScoreText(path: string): string {
  return readFileSync(resolve(repoRoot, path), "utf8");
}

export function compactScoreReplacement(original: string, serialized: string): string | undefined {
  const contents = original.trimEnd();
  if (contents.includes("\n") || contents.includes("\r")) return undefined;
  return `${serialized}${original.slice(contents.length)}`;
}

export function corpusValidator() {
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  addFormats(ajv);
  const validate = ajv.compile(readObject(readFileSync(nativeSchemaPath), nativeSchemaPath));
  return (value: unknown) =>
    validate(value)
      ? []
      : (validate.errors ?? []).map(
          (error) =>
            `${error.instancePath || "/"} ${error.message} (${JSON.stringify(error.params)}; ${error.schemaPath})`,
        );
}

export function reportFailure(path: string, errors: string[]): void {
  console.error(`${path}\n${errors.map((error) => `  ${error}`).join("\n")}`);
}
