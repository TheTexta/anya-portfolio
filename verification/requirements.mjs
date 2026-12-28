import { createHash } from "node:crypto";
import { readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import Ajv from "ajv";

export const read = path => readFileSync(path, "utf8");
export const json = path => JSON.parse(read(path));
export const digest = path => createHash("sha256").update(readFileSync(path)).digest("hex");
export const deliverySuite = "verification/film-delivery.mjs";
const text = {type: "string", pattern: "\\S"};
const list = (items, minItems = 1) => ({type: "array", items, minItems, uniqueItems: true});
const ids = list({type: "string", pattern: "^[A-Z]+-[0-9]{3}$"});
const record = (properties, required = Object.keys(properties)) =>
  ({type: "object", properties, required, additionalProperties: false});
const requirement = record({
  ids, spec: text, sources: list(text), tests: list(text, 0), manual: {type: "boolean"},
  implementation: {enum: ["pending", "partial", "complete"]},
  lifecycle: {enum: ["active", "superseded", "retired"]}, replacedBy: ids, decision: text,
}, ["ids", "sources", "tests", "manual", "implementation"]);
const ajv = new Ajv();
const validate = ajv.compile(record({
  groups: list(record({title: text, spec: text, requirements: list(requirement)})),
  exceptions: list(record({ids, scope: text, criterion: text, decision: text, impact: text, approval: text, revisit: text}), 0),
}));

export function checkRegistry(groups, exceptions, previous = []) {
  if (!validate({groups, exceptions})) throw Error(ajv.errorsText(validate.errors));
  const entries = new Map();
  const specs = new Set(readdirSync("docs").filter(name => name.endsWith(".md") && name !== "design-coverage.md")
    .map(name => `docs/${name}`).filter(path => /^\| [A-Z]+-\d{3} \|/m.test(read(path))));
  const definitions = new Map();
  const files = new Map();
  function file(path) {
    if (!files.has(path)) {
      if (realpathSync(path) !== resolve(".") + sep + path || !read(path).trim()) throw Error(`Invalid file ${path}`);
      files.set(path, read(path));
    }
    return files.get(path);
  }
  for (const [i, group] of groups.entries()) {
    specs.add(group.spec);
    for (const row of group.requirements) {
      const {lifecycle = "active", spec = group.spec} = row;
      specs.add(spec);
      if (!row.manual && !row.tests.length) throw Error(`No verification: ${row.ids}`);
      if ((lifecycle === "superseded") !== Boolean(row.replacedBy) || (lifecycle !== "active" && !row.decision))
        throw Error(`Missing or invalid lifecycle decision: ${row.ids}`);
      for (const path of row.sources) file(path);
      for (const path of row.tests) {
        if (path !== deliverySuite &&
            !/^tests\/(?:[^/]+\.test\.ts|player\/cleanup\.test\.ts|concurrency\/[^/]+\.test\.mjs|(?:e2e|player|acceptance)\/[^/]+\.spec\.ts)$/.test(path))
          throw Error(`Invalid suite ${path}`);
        if (!/\btest(?:\.\w+)?\s*\(/.test(file(path))) throw Error(`Empty suite ${path}`);
      }
      for (const id of row.ids) {
        if (entries.has(id)) throw Error(`Duplicate ${id}`);
        entries.set(id, {...row, spec, id, lifecycle, round: i + 1, title: group.title});
      }
    }
  }
  for (const path of specs) {
    for (const line of file(path).split("\n")) {
      const match = line.match(/^\| ([A-Z]+-\d{3}) \| (.+?) \|$/);
      if (!match) continue;
      const [,id,criteria] = match;
      if (entries.get(id)?.spec !== path || definitions.has(id)) throw Error(`Unmapped or duplicate ${id} in ${path}`);
      definitions.set(id, criteria);
    }
  }
  for (const group of previous) for (const row of group.requirements)
    for (const id of row.ids) if (!entries.has(id)) throw Error(`Removed permanent ID ${id}`);
  if (!entries.get("VERIFY-023")?.tests.includes(deliverySuite))
    throw Error(`VERIFY-023 requires ${deliverySuite}`);
  for (const item of entries.values()) {
    item.criteria = definitions.get(item.id);
    if (!item.criteria) throw Error(`Missing ${item.id} in ${item.spec}`);
    for (const next of item.replacedBy ?? []) {
      if (entries.get(next)?.lifecycle !== "active") throw Error(`Invalid successor ${next}`);
    }
  }
  for (const exception of exceptions) for (const id of exception.ids) {
    const item = entries.get(id);
    if (!item || item.exception || item.lifecycle !== "active") throw Error(`Invalid exception ${id}`);
    item.exception = exception;
  }
  return [...entries.values()];
}

export function registry() {
  return checkRegistry(json("verification/registry.json"), json("verification/exceptions.json"));
}

const sharedMinimum = {
  "film.playback": {
    owner: "dextery-infrastructure/video/client",
    consumers: ["anya-portfolio"],
    enabledBy: ["CMS_ENABLED", "ANYA_PUBLISHING_ENABLED"],
    checks: ["test:player", "test:e2e", "verify:shared"],
  },
  "editor.publication": {
    owner: "dextery-infrastructure",
    consumers: ["anya-portfolio", "arnaudBelec", "bur1alrites", "elliotmairet", "myBrainIsAGoldmine", "portfolio"],
    enabledBy: ["CMS_ENABLED", "CMS_ACCESS_MODE"],
    checks: ["check:features", "test:e2e", "verify:shared"],
  },
  "media.resume": {
    owner: "dextery-infrastructure/video/client",
    consumers: ["anya-portfolio", "bur1alrites", "myBrainIsAGoldmine"],
    enabledBy: ["DEXTERY_MEDIA_ENABLED"],
    checks: ["test:e2e"],
  },
};

export function sharedDependencies(shared, workspace) {
  const features = json("verification/features.json").features;
  const scripts = json("package.json").scripts;
  for (const [name, required] of Object.entries(sharedMinimum)) {
    const entry = shared[name];
    if (entry?.owner !== required.owner ||
        !required.consumers.every(site => entry.consumers?.includes(site)) ||
        !required.enabledBy.every(flag => entry.enabledBy?.includes(flag)) ||
        !required.checks.every(check => entry.checks?.includes(check)))
      throw Error(`Unmapped integration ${name}`);
  }
  const strings = value => Array.isArray(value) && value.length &&
    value.every(item => typeof item === "string" && item.trim()) && new Set(value).size === value.length;
  for (const [name, entry] of Object.entries(shared)) {
    const feature = features.find(feature => feature.id === name);
    if (!feature || !strings(entry.consumers) || !entry.consumers.includes("anya-portfolio") ||
        !strings(entry.enabledBy) || !strings(entry.checks) ||
        !feature.scripts.every(key => entry.checks.includes(key)) ||
        entry.checks.some(key => !Object.hasOwn(scripts,key) || typeof scripts[key] !== "string" || !scripts[key].trim()))
      throw Error(`Unmapped integration ${name}`);
  }
  const {owner, copies = {}} = shared["film.playback"];
  const directory = "src/lib/shared-video";
  const installed = readdirSync(directory, {withFileTypes: true}).filter(entry => entry.name !== ".DS_Store");
  const required = ["player.ts", "player-picture.ts", "player-timeline.ts", "player.css", "upload.ts"];
  for (const file of new Set([...required, ...Object.keys(copies)])) {
    if (!installed.some(entry => entry.name === file && entry.isFile())) throw Error(`Missing vendor copy ${file}`);
  }
  for (const {name: file} of installed) {
    if (!Object.hasOwn(copies, file)) throw Error(`Unpinned vendor copy ${file}: update verification/shared.json`);
    const local = readFileSync(`${directory}/${file}`);
    if (createHash("sha256").update(local).digest("hex") !== copies[file]) throw Error(`Changed vendor copy ${file}`);
    if (workspace && !local.equals(readFileSync(resolve(workspace,owner,file)))) throw Error(`Canonical mismatch ${file}`);
  }
  return {consumers: [...new Set(Object.values(shared).flatMap(entry => entry.consumers))], features: features.map(feature => feature.id)};
}

export function snapshot(root = ".") {
  root = resolve(root);
  const hash = createHash("sha256");
  for (const name of ["src", "public", "supabase/migrations", "tests", "verification", "scripts", "docs", ".github/workflows",
    "package.json", "package-lock.json", "tsconfig.json", "astro.config.mjs", "eslint.config.mjs", "playwright.config.ts",
    "PRODUCT.md", "DESIGN.md", "AGENTS.md", ".nvmrc"]) {
    const path = resolve(root,name);
    const files = statSync(path).isFile() ? [path] :
      readdirSync(path, {recursive:true, withFileTypes:true}).filter(f => f.isFile()).map(f => `${f.parentPath}/${f.name}`).sort();
    for (const file of files) {
      const key = relative(root,file);
      if (["docs/design-coverage.md", "docs/manual-acceptance.md"].includes(key)) continue;
      hash.update(key).update("\0").update(readFileSync(file)).update("\0");
    }
  }
  return hash.digest("hex");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const compare = process.argv[2] === "--shared";
  sharedDependencies(json("verification/shared.json"), compare ? ".." : undefined);
  const previous = !compare && process.argv[2] ? json(process.argv[2]) : [];
  const items = checkRegistry(json("verification/registry.json"), json("verification/exceptions.json"), previous);
  console.log(`${items.length} requirements checked, snapshot ${snapshot()}`);
}
