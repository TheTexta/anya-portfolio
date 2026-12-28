import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, realpathSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { deliverySuite, digest, json, read, sharedDependencies, snapshot } from "./requirements.mjs";

const integrationCase = "VERIFY-023: the origin, edge and legacy proxy require a committed film even while revocation is down";
const gatedCases = [
  "Anya denies uncommitted, stale and withdrawn grants on every public delivery path",
  "actual Postgres: six projects, CLI round trip and project RLS",
];
const files = ["fleet/receipt.json", "service.json", "delivery.json"];
const suites = {[deliverySuite]: "passed"};
const sourceShape = source => /^[a-f0-9]{40}$/.test(source?.head) && /^[a-f0-9]{64}$/.test(source?.tree);

function command(cwd, executable, args, databases = {}) {
  const {PATH, HOME, TMPDIR} = process.env;
  const {status, stdout, stderr, error} = spawnSync(executable, args, {
    cwd, encoding:"utf8", maxBuffer:16 * 1024 * 1024,
    env:{PATH, HOME, TMPDIR, LC_ALL:"C", NO_COLOR:"1", ASTRO_TELEMETRY_DISABLED:"1", npm_config_offline:"true", ...databases},
  });
  function redact(text) {
    for (const value of Object.values(databases)) text = text.replaceAll(value, "[local database]");
    return text.replace(/postgres(?:ql)?:\/\/[^@\s]+@/gi, "postgres://[redacted]@");
  }
  return {exit:status, stdout:redact(stdout ?? ""), stderr:redact(stderr ?? error?.message ?? "")};
}

function verifyFleet(directory, workspace, revision) {
  if (!workspace) throw Error("Shared evidence needs --workspace pointing to the matching fleet checkouts");
  workspace = realpathSync(workspace);
  const anya = join(workspace,"anya-portfolio");
  const infra = join(workspace,"dextery-infrastructure");
  if (snapshot() !== revision || snapshot(anya) !== revision) throw Error("Anya snapshot does not match the fleet workspace");
  const {consumers, features} = sharedDependencies(json("verification/shared.json"), workspace);
  const receipt = json(join(directory,"receipt.json"));
  if (receipt.ok !== true || !sourceShape(receipt.source) || !Array.isArray(receipt.results))
    throw Error("Fleet receipt did not pass");
  const needed = ["infra", ...consumers].sort();
  if (!isDeepStrictEqual(receipt.results.map(result => result.site).sort(), needed) ||
      receipt.results.some(result => !sourceShape(result.source) || result.error !== undefined ||
        !result.steps?.length || result.steps.some(step => step.exit !== 0)))
    throw Error("Fleet receipt lacks complete results for required consumers");
  const infraResult = receipt.results.find(result => result.site === "infra");
  const videoIndex = infraResult.steps.findIndex(step => step.script === "test:video");
  if (!isDeepStrictEqual(infraResult.source, receipt.source) || videoIndex < 0 ||
      !infraResult.steps.some(step => step.script === "verify") ||
      !isDeepStrictEqual([...receipt.results.find(result => result.site === "anya-portfolio").features].sort(), features.sort()))
    throw Error("Fleet receipt lacks required infrastructure or Anya checks");
  const result = command(infra, process.execPath, ["scripts/dex.mjs", "verify", "--affected", "--root", workspace, "--evidence", directory]);
  if (result.exit !== 0 || !result.stdout.split(/\r?\n/).includes("Evidence matches this checkout and selection."))
    throw Error("Fleet verifier rejected the receipt or is unavailable");
  const sources = receipt.results.map(({site,source}) => [site,source.head,source.tree]).sort();
  return {
    sharedRevision:createHash("sha256").update(JSON.stringify(sources)).digest("hex"),
    anya, infra, videoLog:join(directory,`infra-${videoIndex}.log`),
    video:infraResult.steps[videoIndex].video,
    source:{revision, infrastructure:receipt.source, anya:receipt.results.find(result => result.site === "anya-portfolio").source},
  };
}

function tap(stdout) {
  const lines = stdout.split(/\r?\n/);
  const versions = lines.filter(line => /^TAP version /.test(line));
  if (!isDeepStrictEqual(versions, ["TAP version 13"])) throw Error("Missing or ambiguous TAP results");
  const cases = lines.flatMap(line => {
    const match = /^( *)(ok|not ok) (\d+) - (.+?)(?: # (SKIP|TODO)(?: .*)?)?$/.exec(line);
    return match ? [{
      identity:`${match[1]}${match[3]} - ${match[4]}`, title:match[4],
      passed:match[2] === "ok" && !match[5], skipped:match[5] === "SKIP",
    }] : [];
  });
  const counts = {
    tests:cases.length,
    pass:cases.filter(test => test.passed).length,
    skipped:cases.filter(test => test.skipped).length,
    fail:0, cancelled:0, todo:0,
  };
  if (!counts.tests || counts.pass + counts.skipped !== counts.tests ||
      lines.filter(line => /^1\.\./.test(line)).join() !== `1..${cases.filter(test => !test.identity.startsWith(" ")).length}` ||
      Object.entries(counts).some(([key, count]) => lines.filter(line => line.startsWith(`# ${key} `)).join() !== `# ${key} ${count}`))
    throw Error("Incomplete or contradictory TAP results");
  return {cases, counts};
}

function checkLogs(directory, fleet) {
  const service = json(join(directory,"service.json"));
  const delivery = json(join(directory,"delivery.json"));
  for (const run of [service, delivery]) {
    if (run.exit !== 0 || !isDeepStrictEqual(run.source,fleet.source) ||
        typeof run.stdout !== "string" || typeof run.stderr !== "string")
      throw Error("Service or delivery run failed or does not match the verified sources");
  }
  const aggregate = tap(read(fleet.videoLog));
  const full = tap(service.stdout);
  if (!isDeepStrictEqual(fleet.video, {passed:aggregate.counts.pass, skipped:aggregate.counts.skipped}) ||
      full.counts.skipped !== 0 ||
      gatedCases.some(title => full.cases.filter(test => test.title === title).length !== 1) ||
      !isDeepStrictEqual(full.cases.map(test => test.identity), aggregate.cases.map(test => test.identity)))
    throw Error("Service run does not pass all fleet video cases, including gated cases");
  const integration = tap(delivery.stdout);
  const snapshots = delivery.stdout.split(/\r?\n/).filter(line => /^\d+ requirements checked, snapshot /.test(line));
  if (snapshots.length !== 1 || !snapshots[0].endsWith(`snapshot ${fleet.source.revision}`) ||
      integration.counts.skipped !== 0 || integration.cases.filter(test => test.title === integrationCase).length !== 1)
    throw Error("Committed film delivery did not pass for the current snapshot");
}

function checksums(directory) {
  return Object.fromEntries(files.map(file => [file,digest(join(directory,file))]));
}

function fixtureURLs() {
  const databases = {VIDEO_TEST_DATABASE_URL:"/video_tests", LEGACY_INVENTORY_TEST_DATABASE_URL:"/inventory_tests"};
  return Object.fromEntries(Object.entries(databases).map(([key, path]) => {
    const value = process.env[key];
    const url = value && URL.parse(value);
    // PostgreSQL accepts connection options in the query string, including alternate hosts.
    if (!url || !["postgres:", "postgresql:"].includes(url.protocol) ||
        !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
        url.pathname !== path || url.search || url.hash)
      throw Error(`${key} must identify a disposable loopback database named ${path.slice(1)}`);
    return [key,value];
  }));
}

export function collectSharedEvidence(directory, workspace, fleet, revision) {
  const fleetCopy = join(directory,"fleet");
  cpSync(resolve(fleet),fleetCopy,{recursive:true,errorOnExist:true,force:false,verbatimSymlinks:true});
  const before = verifyFleet(fleetCopy, workspace, revision);
  const service = command(before.infra,"npm",["run","test:video"],fixtureURLs());
  writeFileSync(join(directory,"service.json"), JSON.stringify({...service,source:before.source},null,2),{flag:"wx"});
  const delivery = command(before.anya,"npm",["run","verify:shared"]);
  writeFileSync(join(directory,"delivery.json"), JSON.stringify({...delivery,source:before.source},null,2),{flag:"wx"});
  if (service.exit !== 0 || delivery.exit !== 0)
    return {status:"failed", detail:"Service or committed delivery command failed; see saved output"};
  const after = verifyFleet(fleetCopy, workspace, revision);
  if (!isDeepStrictEqual(after.source, before.source)) throw Error("Shared sources changed during verification");
  checkLogs(directory,after);
  return {status:"passed", detail:"Fleet, full video service and committed delivery verified", suites, checks:checksums(directory)};
}

export function validateSharedEvidence(record, directory, workspace) {
  if (!/^shared-[a-zA-Z0-9]+$/.test(record.run) || !isDeepStrictEqual(record.suites,suites))
    throw Error("Missing shared run or committed delivery suite");
  const run = resolve(directory,record.run);
  if (!isDeepStrictEqual(record.checks,checksums(run))) throw Error("Shared artifacts are missing or changed");
  const fleet = verifyFleet(join(run,"fleet"),workspace,record.revision);
  checkLogs(run,fleet);
  return fleet.sharedRevision;
}
