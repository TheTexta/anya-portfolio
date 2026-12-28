import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmdirSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { json, read, snapshot } from "./requirements.mjs";
import { attemptStatus, coverageReductions, digest, evidence, loadJob, missingBrowsers, worst } from "./results.mjs";
import { collectSharedEvidence } from "./shared-evidence.mjs";

const jobs = {
  verify: ["verify"],
  coverage: ["test:coverage"],
  postgres: ["test:postgres"],
  browser: ["test:e2e", "tests/e2e"],
  player: ["test:player", "tests/player"],
  acceptance: ["test:acceptance", "tests/acceptance"],
  candidates: ["test:candidates", "tests/acceptance"],
  visual: ["test:visual", "tests/acceptance"],
};
const {values, positionals: requested} = parseArgs({
  allowPositionals:true, options:{workspace:{type:"string"}, fleet:{type:"string"}, validate:{type:"boolean"}},
});
const revision = snapshot();
const directory = resolve(evidence,revision);
const environment = `${process.platform} ${process.arch} ${process.version}`;

function previousAttempts(file) {
  const previous = existsSync(file) ? json(file) : null;
  if (previous?.revision !== revision) return [];
  const {run, status, detail, evidence, sha256} = previous;
  return [...(previous.attempts ?? []), {run,status,detail,evidence,sha256}];
}

function sharedJob({workspace, fleet, validate}) {
  if (!workspace || Boolean(fleet) === Boolean(validate))
    throw Error("Use shared --workspace <fleet workspace> with --fleet <receipt directory> or --validate");
  if (validate) {
    const job = loadJob("shared",directory,workspace);
    const status = attemptStatus(job.status ?? "unrun",job.attempts);
    console.log(`shared: ${status}. ${job.detail ?? "No matching run"}`);
    if (status === "passed") console.log(`sharedRevision: ${job.sharedRevision}`);
    return status === "passed";
  }
  mkdirSync(directory,{recursive:true});
  const lock = join(directory,"shared.lock");
  mkdirSync(lock);
  try {
    const file = join(directory,"shared.json");
    const attempts = previousAttempts(file);
    const runDirectory = mkdtempSync(join(directory,"shared-"));
    const run = basename(runDirectory);
    const output = `${runDirectory}.json`;
    function record(result) {
      const {status, detail, suites = {}} = result;
      const sha256 = existsSync(output) ? digest(output) : null;
      const summary = {revision,run,attempts,environment,status,detail,suites,evidence:basename(output),sha256};
      const pending = join(runDirectory,"summary.json");
      writeFileSync(pending,JSON.stringify(summary,null,2),{flag:"wx"});
      renameSync(pending,file);
    }
    record({status:"blocked",detail:"Run interrupted or incomplete"});
    let result;
    try {
      result = collectSharedEvidence(runDirectory,workspace,fleet,revision);
    } catch (error) {
      result = {status:"blocked",detail:error.message.split(/\r?\n/,1)[0]};
    }
    writeFileSync(output,JSON.stringify({
      job:"shared",revision,run,attempt:attempts.length + 1,attempts,environment,suites:{}, ...result,
    },null,2),{flag:"wx"});
    record(result);
    const status = attemptStatus(result.status,attempts);
    console.log(`shared: ${status}. ${result.detail}\nEvidence: ${runDirectory}`);
    return status === "passed";
  } finally {
    rmdirSync(lock);
  }
}

const shared = requested.length === 1 && requested[0] === "shared";
if (shared) {
  if (!sharedJob(values)) process.exitCode = 1;
} else {
  if (Object.keys(values).length) throw Error("Workspace and fleet options require the shared job");
  mkdirSync(directory, {recursive:true});
}
const localJobs = shared ? [] : requested.length ? requested : Object.keys(jobs).filter(name => name !== "visual");
for (const name of localJobs) {
  if (!Object.hasOwn(jobs, name)) throw Error(`Unknown job ${name}`);
  const [command, dir] = jobs[name];
  const file = `${directory}/${name}.json`;
  const output = resolve(directory, `${name}-${randomUUID()}.${dir ? "json" : "jsonl"}`);
  const suites = {};
  const attempts = previousAttempts(file);
  const record = (status, detail) => writeFileSync(file, JSON.stringify({
    revision,status,detail,suites,attempts,environment,evidence:basename(output),
    sha256:existsSync(output) ? digest(output) : null,
  }, null, 2));
  record("blocked", "Run interrupted or incomplete");
  const env = {...process.env, ASTRO_TELEMETRY_DISABLED:"1"};
  if (dir) env.PLAYWRIGHT_JSON_OUTPUT_FILE = output;
  else env.ANYA_TEST_EVENTS = output;
  if (name === "browser") {
    env.ANYA_ADOPTION_PHASE = "current";
    env.ANYA_ADOPTION_EVIDENCE = `${directory}/cms`;
  }
  const result = spawnSync("npm", ["run", command, ...dir ? ["--","--reporter=line,json"] : []], {stdio:"inherit", env});
  let status = result.status === 0 ? "passed" : "failed";
  let detail = `npm run ${command}`;
  if (dir) {
    if (!existsSync(output)) status = worst([status,"blocked"]);
    else {
      const run = json(output);
      const outcomes = [];
      const projects = new Set();
      function visit(suite) {
        for (const child of suite.suites ?? []) visit(child);
        for (const spec of suite.specs) for (const item of spec.tests) {
          const path = join(dir, basename(spec.file));
          projects.add(`${item.projectName}/${basename(spec.file)}`);
          const state = item.status === "expected" ?
            item.expectedStatus === "passed" && item.results.length === 1 && item.results[0].status === "passed" ? "passed" : "blocked" :
            {unexpected:"failed", skipped:"skipped", flaky:"flaky"}[item.status] ?? "blocked";
          suites[path] = worst([suites[path], state]);
          outcomes.push(state);
        }
      }
      run.suites.forEach(visit);
      if (dir === "tests/acceptance") {
        const missing = missingBrowsers(name,projects);
        for (const pair of missing) {
          const path = join(dir,basename(pair));
          suites[path] = worst([suites[path],"blocked"]);
        }
        if (missing.length) detail += `, missing ${missing.join(", ")}`;
      } else {
        for (const file of readdirSync(dir).filter(file => file.endsWith(".spec.ts")))
          suites[join(dir,file)] ??= "blocked";
      }
      status = worst([status,...Object.values(suites)]);
      status = worst([status, outcomes.length ? worst(outcomes) : "blocked"]);
      detail += `, ${outcomes.length} cases, ${outcomes.filter(s => s !== "passed").length} incomplete`;
      if (name === "candidates") detail += ", unapproved captures and diagnostics";
    }
  } else {
    const folder = name === "postgres" ? "tests/concurrency" : "tests";
    const events = existsSync(output) ? read(output).trim().split("\n").map(line => JSON.parse(line)) : [];
    for (const event of events) suites[event.file] = worst([suites[event.file],event.status]);
    for (const path of readdirSync(folder).filter(f => f.endsWith(name === "postgres" ? ".test.mjs" : ".test.ts")))
      suites[join(folder,path)] ??= "blocked";
    status = worst([status,...Object.values(suites)]);
    detail += `, ${events.length} cases`;
    if (name === "coverage" && status === "passed") {
      const summary = json(".impeccable/review/coverage/coverage-summary.json");
      const inventory = readdirSync("src",{recursive:true}).filter(p => p.endsWith(".ts") && !p.endsWith(".d.ts"));
      const missing = inventory.filter(f => !Object.keys(summary).some(path => path.endsWith(`/src/${f}`)));
      appendFileSync(output, JSON.stringify({coverage:summary}) + "\n");
      const reductions = coverageReductions(summary, json("verification/coverage.json"));
      detail += `, ${inventory.length} TypeScript files, ` + ["lines","branches","functions"].map(k => `${summary.total[k].pct}% ${k}`).join(", ");
      if (missing.length || reductions.length) {
        status = "failed";
        if (missing.length) detail += `, unmeasured: ${missing.join(", ")}`;
        if (reductions.length) detail += `, coverage decreased: ${reductions.join(", ")}`;
        console.error(detail);
      }
    }
  }
  if (snapshot() !== revision) throw Error("Verification inputs changed during execution");
  if (existsSync(output)) {
    const verification = {job:name,revision,status,attempt:attempts.length + 1,suites};
    if (dir) writeFileSync(output,JSON.stringify({...json(output),verification}));
    else appendFileSync(output,JSON.stringify({verification}) + "\n");
  }
  record(status, detail);
  if (attemptStatus(status,attempts) !== "passed") process.exitCode = 1;
}
if (!requested.length) {
  const report = spawnSync(process.execPath, ["verification/results.mjs"], {stdio:"inherit"});
  if (report.status !== 0) process.exitCode = 1;
}
