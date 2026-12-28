import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";

const tests = readdirSync("tests").filter(name => name.endsWith(".test.ts")).map(name => `tests/${name}`);
const integration = "tests/dev-published.test.ts";
const runner = ["--import", "tsx", "--test", "--test-reporter=./verification/node-reporter.mjs", "--test-concurrency=2"];

// Vite's SSR module offsets are incompatible with the tsx source maps for the same files.
for (const args of [
  ["node_modules/c8/bin/c8.js", "--all", "--include=src/**/*.ts", "--exclude=**/*.d.ts",
    "--reports-dir=.impeccable/review/coverage", "--reporter=text-summary", "--reporter=json-summary",
    process.execPath, ...runner, ...tests.filter(path => path !== integration)],
  [...runner, integration],
]) {
  const result = spawnSync(process.execPath, args, { stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exitCode = 1;
}
