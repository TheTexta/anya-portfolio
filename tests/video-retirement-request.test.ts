import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

test("private-host requester strictly validates 200/aggregate JSON and redacts redirects, bodies and exceptions", () => {
  const result = spawnSync("python3", ["-B", fileURLToPath(new URL("./video-retirement-request_test.py", import.meta.url))], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  assert.equal(result.stdout, "");
});
