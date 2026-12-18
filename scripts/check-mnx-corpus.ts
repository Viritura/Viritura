import { corpusValidator, readScore, reportFailure, trackedCorpus } from "./mnx-upgrade/corpus";

const validate = corpusValidator();
const paths = trackedCorpus();
let failures = 0;
for (const path of paths) {
  let errors: string[];
  try {
    errors = validate(readScore(path));
  } catch (error) {
    errors = [String(error)];
  }
  if (errors.length > 0) {
    failures++;
    reportFailure(path, errors);
  }
}
console.log(`Checked ${paths.length} tracked MNX files; ${failures} invalid.`);
if (failures > 0) process.exitCode = 1;
