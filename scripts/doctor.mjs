import { readFileSync } from "node:fs";
import { supportedNodeVersion } from "./local-environment.mjs";

const root = new URL("../", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("package.json", root), "utf8"));
const lock = JSON.parse(readFileSync(new URL("package-lock.json", root), "utf8"));
const failures = [];
if (!supportedNodeVersion(process.versions.node)) failures.push("Node must be >=22.23.4 <23.");
const dependencies = { ...manifest.dependencies, ...manifest.devDependencies };
for (const name of Object.keys(dependencies).sort()) {
  try {
    const installed = JSON.parse(readFileSync(new URL(`node_modules/${name}/package.json`, root), "utf8"));
    const expected = lock.packages?.[`node_modules/${name}`]?.version;
    if (!expected || installed.version !== expected) failures.push(`${name}: installed version does not match package-lock.json.`);
  } catch {
    failures.push(`${name}: missing or unreadable installed package.`);
  }
}
console.log(`Node ${process.versions.node}; checked ${Object.keys(dependencies).length} direct dependencies against the lockfile.`);
console.log("Local read-only diagnostic: no environment files, credentials, network, installs or backend probes.");
for (const failure of failures) console.error(`FAIL: ${failure}`);
if (failures.length) process.exitCode = 1;
else console.log("OK: Node and direct dependencies are ready. Run npm run verify for project checks.");
