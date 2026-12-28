import { createInterface } from "node:readline";
import { internationalHostname, safeLink } from "../src/lib/cms/content.ts";

const hosts = new Set();
let count = 0;
for await (const line of createInterface({ input: process.stdin })) {
  count++;
  try {
    const { href } = JSON.parse(line);
    const normalized = safeLink(href);
    if (normalized !== href) throw new Error();
    const hostname = internationalHostname(normalized);
    if (hostname) hosts.add(hostname);
  } catch {
    console.error(`Invalid or noncanonical link at row ${count}.`);
    process.exitCode = 1;
  }
}
if (!process.exitCode) {
  console.error(`${count} links checked; ${hosts.size} international hosts.`);
  console.log(JSON.stringify([...hosts].sort()));
}
