import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkRegistry, deliverySuite, json, registry, sharedDependencies, snapshot } from "../verification/requirements.mjs";
import { attemptStatus, coverageReductions, digest, evaluate, loadJob, loadReviews, missingBrowsers, required, worst } from "../verification/results.mjs";

test("VERIFY-011: Chromium passes cannot replace missing WebKit and Firefox journeys", () => {
  const pairs = new Set(["chromium/journeys.spec.ts","chromium/layout.spec.ts","chromium/accessibility.spec.ts"]);
  const missing = missingBrowsers("acceptance",pairs);
  assert.deepEqual(missing.sort(),["firefox/journeys.spec.ts","firefox/layout.spec.ts",
    "webkit/accessibility.spec.ts","webkit/journeys.spec.ts","webkit/layout.spec.ts"]);
  assert.deepEqual(missingBrowsers("acceptance",new Set([...pairs,...missing])),[]);
  assert.deepEqual(missingBrowsers("candidates",new Set(["visual/visual.spec.ts"])),["diagnostics/diagnostics.spec.ts"]);
});

test("VERIFY-027: interrupted setup and a failed test remain distinct after a retry", () => {
  assert.equal(attemptStatus("passed",[{status:"blocked"}]),"blocked");
  assert.equal(attemptStatus("passed",[{status:"skipped"}]),"blocked");
  assert.equal(attemptStatus("passed",[{status:"failed"}]),"flaky");
  assert.equal(attemptStatus("passed",[{status:"passed"}]),"passed");
  const item = { ...registry().find(row => row.id === "VERIFY-023")!, tests:["verification/film-delivery.mjs"] };
  const job = {
    revision:"v1", status:"passed", suites:{"verification/film-delivery.mjs":"passed"},
    environment:"test", detail:"fixture", evidence:"run",
  };
  for (const status of ["blocked", "skipped", "failed"]) {
    const result = evaluate([item],"v1",{shared:{...job,attempts:[{status}]}},{});
    assert.equal(result.rows[0].automated,status === "failed" ? "flaky" : "blocked");
    assert.equal(result.rows[0].verified,false);
  }
});

test("VERIFY-019: hosted cleanup evidence is distinct from local player checks", () => {
  const suite = "tests/player/cleanup.test.ts";
  const item = { ...registry().find(row => row.id === "VERIFY-019")!, tests: [suite] };
  const job = {revision:"v1",status:"passed",suites:{[suite]:"passed"},environment:"linux",detail:"fixture",evidence:"run"};
  assert.equal(evaluate([item],"v1",{player:job},{}).rows[0].automated,"unrun");
  assert.equal(evaluate([item],"v1",{linux:job},{}).rows[0].automated,"passed");
});

test("VERIFY-023: shared verification must include the committed film delivery suite", () => {
  const suite = "verification/film-delivery.mjs";
  const requirement = registry().find(row => row.id === "VERIFY-023")!;
  assert.ok(requirement.tests.includes(suite));
  const item = { ...requirement, tests: [suite] };
  const job = { revision:"v1", status:"passed", suites:{[suite]:"passed"}, environment:"local", detail:"fixture", evidence:"run" };
  assert.equal(evaluate([item],"v1",{verify:job,shared:{...job,suites:{}}},{}).rows[0].automated,"unrun");
  assert.equal(evaluate([item],"v1",{shared:job},{}).rows[0].automated,"passed");
});

test("VERIFY-031: an independent review needs a different reviewer and a supporting record", t => {
  const item = registry().find(row => row.id === "VERIFY-031")!;
  const review = {revision:"v1",result:"approved",reviewer:"self",environment:"local",evidence:"does-not-exist"};
  assert.equal(evaluate([item],"v1",{},{[item.id]:review}).rows[0].manual,"pending");
  const dir = mkdtempSync(join(tmpdir(),"anya-reviews-"));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const file = join(dir,"review.txt");
  writeFileSync(file,"Reviewed locally");
  const shared = {revision:"v1",sharedRevision:"a".repeat(64),status:"passed",environment:"local",detail:"fixture",evidence:"shared.json"};
  const approved = {...review,sharedRevision:shared.sharedRevision,author:"Ada",reviewer:"Sam",evidence:"review.txt",sha256:digest(file)};
  const result = () => evaluate([item],"v1",{shared},loadReviews(dir)).rows[0].manual;
  writeFileSync(join(dir,"reviews.json"),JSON.stringify({[item.id]:{...approved,reviewer:" ADA "}}));
  assert.equal(result(),"pending");
  writeFileSync(join(dir,"reviews.json"),JSON.stringify({[item.id]:approved}));
  assert.equal(result(),"approved");
  assert.equal(evaluate([item],"v1",{},loadReviews(dir)).rows[0].manual,"pending");
  writeFileSync(file,"Recalled");
  assert.equal(result(),"pending");
});

test("VERIFY-030: a matching digest cannot turn a stale external failure into a pass", t => {
  const dir = mkdtempSync(join(tmpdir(),"anya-history-"));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const raw = join(dir,"ci-run.json");
  const run = {job:"ci",revision:"v1",status:"passed",attempt:1,run:"fixture",suites:{}};
  for (const change of [{status:"failed"},{revision:"v0"},{job:"linux"},{attempt:2},{suites:{test:"failed"}}]) {
    writeFileSync(raw,JSON.stringify({...run,...change}));
    writeFileSync(join(dir,"ci.json"),JSON.stringify({...run,evidence:"ci-run.json",sha256:digest(raw)}));
    assert.equal(loadJob("ci",dir).status,"blocked");
  }
});

test("VERIFY-020/023: shared release checks require current fleet, service and committed delivery evidence", t => {
  const dir = mkdtempSync(join(realpathSync(tmpdir()),"anya-fleet-fixture-"));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const workspace = join(dir,"workspace");
  const anya = join(workspace,"anya-portfolio");
  const primary = join(dir,"primary");
  const infra = join(workspace,"dextery-infrastructure");
  for (const checkout of [anya, primary]) {
    mkdirSync(join(checkout,".github"),{recursive:true});
    mkdirSync(join(checkout,"supabase"),{recursive:true});
    cpSync("docs",join(checkout,"docs"),{recursive:true});
  }
  for (const path of ["src", "public", "supabase/migrations", "tests", "verification", "scripts", ".github/workflows",
    "package.json", "package-lock.json", "tsconfig.json", "astro.config.mjs", "eslint.config.mjs", "playwright.config.ts",
    "PRODUCT.md", "DESIGN.md", "AGENTS.md", ".nvmrc"]) {
    symlinkSync(join(process.cwd(),path),join(anya,path));
    cpSync(path,join(primary,path),{recursive:true});
  }
  writeFileSync(join(anya,"docs/design-coverage.md"),"Different generated report");
  mkdirSync(join(infra,"scripts"),{recursive:true});
  cpSync("src/lib/shared-video",join(infra,"video/client"),{recursive:true});
  const serviceFile = join(infra,"video/service.mjs");
  writeFileSync(serviceFile,"original service source");
  writeFileSync(join(infra,"scripts/dex.mjs"),`
    import assert from "node:assert/strict";
    import { createHash } from "node:crypto";
    import { readFileSync } from "node:fs";
    import { dirname, join } from "node:path";
    const [command, selection, rootFlag, workspace, flag, run] = process.argv.slice(2);
    assert.deepEqual([command, selection, rootFlag, flag],["verify","--affected","--root","--evidence"]);
    assert.equal(workspace,dirname(process.cwd()));
    const receipt = JSON.parse(readFileSync(join(run,"receipt.json")));
    assert.equal(receipt.source.tree,createHash("sha256").update(readFileSync("video/service.mjs")).digest("hex"));
    console.log("Evidence matches this checkout and selection.");
  `);
  const run = "shared-fixture";
  const bundle = join(dir,run);
  mkdirSync(join(bundle,"fleet"),{recursive:true});
  const revision = snapshot();
  const infrastructure = {head:"a".repeat(40),tree:digest(serviceFile)};
  const siteSource = {head:"b".repeat(40),tree:"c".repeat(64)};
  const inventory = json("verification/shared.json")["editor.publication"].consumers;
  const features = json("verification/features.json").features.map((feature: {id:string}) => feature.id);
  const receipt = {
    ok:true, source:infrastructure, results:[
      {site:"infra",source:infrastructure,steps:[
        {script:"verify",exit:0}, {script:"test:video",exit:0,video:{passed:1,skipped:2}},
      ]},
      ...inventory.map((site: string) => ({site,source:siteSource,steps:[{script:"test",exit:0}],features})),
    ],
  };
  const tap = (cases: string[], skipped = 0) => [
    "TAP version 13", ...cases, `1..${cases.length}`, `# tests ${cases.length}`,
    `# pass ${cases.length - skipped}`, "# fail 0", "# cancelled 0", `# skipped ${skipped}`, "# todo 0",
  ].join("\n");
  const source = {revision, infrastructure, anya:siteSource};
  const videoApprovals = [
    "ok 1 - ordinary case",
    "ok 2 - Anya denies uncommitted, stale and withdrawn grants on every public delivery path",
    "ok 3 - actual Postgres: six projects, CLI round trip and project RLS",
  ];
  const fleetApprovals = videoApprovals.map((row,index) => index === 0 ? row : `${row} # SKIP`);
  const service = {source,exit:0,stderr:"",stdout:tap(videoApprovals)};
  const caseTitle = "VERIFY-023: the origin, edge and legacy proxy require a committed film even while revocation is down";
  const delivery = {source,exit:0,stderr:"",stdout:`264 requirements checked, snapshot ${revision}\n${tap([`ok 1 - ${caseTitle}`])}`};
  writeFileSync(join(bundle,"fleet/infra-1.log"),tap(fleetApprovals,2));
  const base = {
    job:"shared",revision,run,status:"passed",attempt:1,attempts:[],suites:{[deliverySuite]:"passed"},
    environment:"test",detail:"fixture",
  };
  const save = (changes: {receipt?: unknown; service?: unknown; delivery?: unknown; metadata?: object} = {}) => {
    const artifacts = {"fleet/receipt.json":changes.receipt ?? receipt,"service.json":changes.service ?? service,"delivery.json":changes.delivery ?? delivery};
    const checks = Object.fromEntries(Object.entries(artifacts).map(([file,value]) => {
      const path = join(bundle,file);
      writeFileSync(path,JSON.stringify(value));
      return [file,digest(path)];
    }));
    const raw = join(dir,`${run}.json`);
    const record = {...base,checks,...changes.metadata};
    writeFileSync(raw,JSON.stringify(record));
    writeFileSync(join(dir,"shared.json"),JSON.stringify({...record,evidence:`${run}.json`,sha256:digest(raw)}));
  };
  const job = () => loadJob("shared",dir,workspace);
  save();
  assert.equal(job().status,"passed",job().detail);
  const shared = job();
  const items = registry().filter(row => ["VERIFY-020","VERIFY-023","VERIFY-031"].includes(row.id));
  const reviews = Object.fromEntries(items.map(item => [item.id, {
    revision, reviewer:"Sam", author:"Ada", result:"approved", environment:"local", evidence:"review.txt",
    sharedRevision:shared.sharedRevision,
  }]));
  const decisions = () => evaluate(items, revision, {shared:job()}, reviews).rows.map((item: {manual:string}) => item.manual);
  assert.deepEqual(decisions(),["approved","approved","approved"]);
  writeFileSync(serviceFile,"updated service source");
  infrastructure.tree = digest(serviceFile);
  save();
  assert.equal(job().status,"passed");
  assert.deepEqual(decisions(),["pending","pending","pending"]);
  writeFileSync(serviceFile,"original service source");
  infrastructure.tree = digest(serviceFile);
  save();
  assert.deepEqual(decisions(),["approved","approved","approved"]);
  save({receipt:{...receipt,results:receipt.results.map(result=>result.site==="portfolio"
    ? {...result,source:{...siteSource,tree:"d".repeat(64)}} : result)}});
  assert.equal(job().status,"passed");
  assert.deepEqual(decisions(),["pending","pending","pending"]);
  save();
  assert.equal(loadJob("shared",dir).status,"blocked");
  save({receipt:{...receipt,ok:false}});
  assert.match(job().detail,/Fleet receipt did not pass/);
  save({receipt:{...receipt,results:receipt.results.slice(0,-1)}});
  assert.match(job().detail,/required consumers/);
  save({receipt:{...receipt,results:[{...receipt.results[0],steps:[receipt.results[0].steps[0]]},...receipt.results.slice(1)]}});
  assert.match(job().detail,/required infrastructure/);
  save({service:{...service,stdout:tap(["ok 1 - ordinary case","ok 2 - other case"])}});
  assert.match(job().detail,/gated cases/);
  save({service:{...service,stdout:tap(fleetApprovals,2)}});
  assert.match(job().detail,/gated cases/);
  save({service:{...service,source:{...source,infrastructure:{...infrastructure,tree:"0".repeat(64)}}}});
  assert.match(job().detail,/does not match the verified sources/);
  save({delivery:{...delivery,exit:1}});
  assert.match(job().detail,/run failed/);
  save({delivery:{...delivery,stdout:delivery.stdout.replace(caseTitle,"another test")}});
  assert.match(job().detail,/Committed film delivery did not pass/);
  save({metadata:{suites:{}}});
  assert.match(job().detail,/committed delivery suite/);
  save({metadata:{environment:""}});
  assert.match(job().detail,/job metadata/);
  save();
  rmSync(join(bundle,"service.json"));
  assert.equal(job().status,"blocked");
  save();
  writeFileSync(serviceFile,"edited service without a new HEAD");
  assert.match(job().detail,/Fleet verifier rejected/);
  writeFileSync(join(anya,"docs/verification.md"),"changed source document");
  assert.match(job().detail,/Anya snapshot does not match/);

  cpSync("docs/verification.md",join(anya,"docs/verification.md"));
  writeFileSync(serviceFile,"original service source");
  symlinkSync(join(process.cwd(),"node_modules"),join(primary,"node_modules"));
  const bin = join(dir,"bin");
  mkdirSync(bin);
  writeFileSync(join(bin,"npm"),`#!/usr/bin/env node
    const { readFileSync } = require("node:fs");
    const name = process.argv[3];
    if (name === "test:video" && !process.env.VIDEO_TEST_DATABASE_URL) process.exit(1);
    if (name === "test:video") console.error(process.env.VIDEO_TEST_DATABASE_URL);
    const record = JSON.parse(readFileSync(${JSON.stringify(dir)} + "/" + name + ".json"));
    process.stdout.write(record.stdout);
    process.exitCode = record.exit;
  `,{mode:0o700});
  writeFileSync(join(dir,"verify:shared.json"),JSON.stringify(delivery));
  const invoke = (...args: string[]) => spawnSync(process.execPath,args,{
    cwd:primary,encoding:"utf8",
    env:{
      ...process.env,PATH:`${bin}:${process.env.PATH}`,
      VIDEO_TEST_DATABASE_URL:"postgresql://fixture@127.0.0.1:55432/video_tests",
      LEGACY_INVENTORY_TEST_DATABASE_URL:"postgresql://fixture@127.0.0.1:55432/inventory_tests",
    },
  });
  const collect = () => invoke("verification/run.mjs","shared","--workspace",workspace,"--fleet",join(bundle,"fleet"));
  const recheck = () => invoke("verification/run.mjs","shared","--workspace",workspace,"--validate");
  const unlisted = join(primary,"src/lib/shared-video/unlisted.ts");
  writeFileSync(unlisted,"export const unlisted = true;");
  const drift = invoke("verification/requirements.mjs");
  assert.equal(drift.status,1);
  assert.match(drift.stderr,/Unpinned vendor copy unlisted\.ts/);
  rmSync(unlisted);
  writeFileSync(join(dir,"test:video.json"),JSON.stringify(service));
  const first = collect();
  assert.equal(first.status,0,first.stderr + first.stdout);
  assert.match(recheck().stdout,/shared: passed/);
  assert.ok(recheck().stdout.includes(`sharedRevision: ${shared.sharedRevision}`));
  const report = invoke("verification/results.mjs");
  assert.equal(report.status,0,report.stderr);
  const unavailable = invoke("verification/results.mjs","--release");
  assert.match(unavailable.stdout,/shared: blocked/,unavailable.stderr);
  const release = invoke("verification/results.mjs","--release","--workspace",workspace);
  assert.equal(release.status,1);
  assert.doesNotMatch(release.stdout,/shared: blocked/);
  writeFileSync(join(dir,"test:video.json"),JSON.stringify({...service,exit:1}));
  assert.match(collect().stdout,/shared: failed/);
  writeFileSync(join(dir,"test:video.json"),JSON.stringify(service));
  assert.match(collect().stdout,/shared: flaky/);
  assert.match(recheck().stdout,/shared: flaky/);
  const collected = join(primary,".impeccable/review/verification",revision);
  const summary = json(join(collected,"shared.json"));
  assert.equal(json(join(collected,summary.run,"service.json")).stderr.trim(), "[local database]");
  assert.deepEqual(summary.attempts.map((attempt: {status:string}) => attempt.status),["passed","failed"]);
  const prior = summary.attempts[1];
  assert.equal(digest(join(collected,prior.evidence)),prior.sha256);
  prior.status = "passed";
  const currentPath = join(collected,summary.evidence);
  const current = {...json(currentPath),attempts:summary.attempts};
  writeFileSync(currentPath,JSON.stringify(current));
  writeFileSync(join(collected,"shared.json"),JSON.stringify({...summary,sha256:digest(currentPath)}));
  assert.match(recheck().stdout,/shared: blocked/);
});

test("VERIFY-028: full-source coverage rejects a reduction or a missing measure", () => {
  const baseline = { lines: 50, branches: 65, functions: 85 };
  const summary = { total: { lines: {pct:50}, branches: {pct:71}, functions: {pct:85} } };
  assert.deepEqual(coverageReductions(summary, baseline), []);
  summary.total.functions.pct = 84.99;
  assert.deepEqual(coverageReductions(summary, baseline), ["functions"]);
  assert.throws(() => coverageReductions({total:{}}, baseline), /Invalid coverage/);
});

test("VERIFY-016: a visual candidate cannot satisfy comparison to an approved baseline", () => {
  const suite = "tests/acceptance/visual.spec.ts";
  const item = { ...registry().find(row => row.id === "VERIFY-016")!, manual: false, tests: [suite] };
  const candidates = {revision:"v1", status:"passed", suites:{[suite]:"passed"}, environment:"test", detail:"candidate", evidence:"run"};
  const outcome = evaluate([item], "v1", { candidates }, {});
  assert.equal(outcome.rows[0].automated, "unrun");
  assert.ok(outcome.blockers.includes("visual: unrun"));
  const incomplete = evaluate([item], "v1", {
    candidates, visual: { ...candidates, suites: {} }, ci: candidates,
  }, {});
  assert.equal(incomplete.rows[0].automated, "unrun");
  assert.ok(incomplete.blockers.includes(item.id));
});

test("each approved ID resolves in both directions with real implementation and test references", () => {
  const items = registry();
  assert.ok(items.length);
  const groups = json("verification/registry.json");
  const exceptions = json("verification/exceptions.json");
  const [first, second] = groups[0].requirements;
  const replace = (change: Record<string, unknown>) => {
    const copy = structuredClone(groups);
    Object.assign(copy[0].requirements[0], change);
    return () => checkRegistry(copy, exceptions);
  };
  assert.throws(replace({ids: second.ids}), /Duplicate/);
  assert.throws(replace({ids: ["CORE-999"]}), /Unmapped/);
  assert.throws(replace({sources:["src/gone.astro"]}), /ENOENT/);
  assert.throws(replace({tests:["tests/missing.test.ts"]}), /ENOENT/);
  assert.throws(replace({tests:["AGENTS.md"]}), /Invalid suite/);
  assert.throws(replace({manual:false,tests:[]}), /No verification/);
  assert.throws(replace({implementation:"unknown"}), /allowed values/);
  assert.throws(replace({lifecycle:"superseded",decision:"fixture",replacedBy:first.ids}), /Invalid successor/);
  assert.throws(() => checkRegistry(groups, exceptions, [{requirements:[{ids:["LOST-001"]}]}]), /Removed permanent/);
  assert.throws(() => checkRegistry(groups.slice(0,-1), exceptions), /Unmapped/);
  assert.throws(() => checkRegistry(groups, [...exceptions,{...exceptions[0],ids:["LOST-002"]}]), /Invalid exception/);
  const missingDelivery = structuredClone(groups);
  for (const group of missingDelivery) {
    for (const row of group.requirements) row.tests = row.tests.filter((path: string) => path !== deliverySuite);
  }
  assert.throws(() => checkRegistry(missingDelivery, exceptions), /VERIFY-023 requires/);
});

test("shared source pins and the consuming site's executable checks must agree", () => {
  const shared = json("verification/shared.json");
  sharedDependencies(shared);
  const { ["editor.publication"]: removed, ...incomplete } = shared;
  assert.ok(removed);
  assert.throws(() => sharedDependencies(incomplete), /Unmapped integration/);
  const noDelivery = structuredClone(shared);
  noDelivery["editor.publication"].checks = ["check:features", "test:e2e"];
  assert.throws(() => sharedDependencies(noDelivery), /Unmapped integration/);
  const noConsumer = structuredClone(shared);
  noConsumer["editor.publication"].consumers = ["anya-portfolio"];
  assert.throws(() => sharedDependencies(noConsumer), /Unmapped integration/);
  const extra = structuredClone(shared);
  extra["film.playback"].copies["missing.ts"] = "0".repeat(64);
  assert.throws(() => sharedDependencies(extra), /Missing vendor copy missing\.ts/);
  const unlisted = structuredClone(shared);
  delete unlisted["film.playback"].copies["player-picture.ts"];
  assert.throws(() => sharedDependencies(unlisted), /Unpinned vendor copy player-picture\.ts/);
  for (const file of Object.keys(shared["film.playback"].copies)) {
    const stale = structuredClone(shared);
    stale["film.playback"].copies[file] = "stale";
    assert.throws(() => sharedDependencies(stale), /Changed vendor copy/);
  }
  shared["media.resume"].checks.push("missing");
  assert.throws(() => sharedDependencies(shared), /Unmapped integration/);
});

test("stale approvals, incomplete evidence, flaky runs and failures block release even for an accepted exception", () => {
  const item = {...registry().find(row => row.id === "ART-007")!, implementation:"complete", tests:["fixture"]};
  const jobs = Object.fromEntries(required.map(name => [name, {
    revision:"v1",status:"passed",suites:{fixture:"passed"},environment:"test",detail:"fixture",evidence:"run",
  }]));
  const review = {revision:"v1",result:"approved",reviewer:"Owner",environment:"Phone",evidence:"Capture"};
  const reviews = {[item.id]:review};
  assert.deepEqual(evaluate([item],"v1",jobs,reviews).blockers, []);
  assert.ok(evaluate([item],"v2",jobs,reviews).blockers.includes(item.id));
  assert.ok(evaluate([item],"v1",jobs,{}).blockers.includes(item.id));
  assert.ok(evaluate([item],"v1",{...jobs,ci:{revision:"v1",status:"passed"}},reviews).blockers.length);
  assert.ok(evaluate([item],"v1",{...jobs,ci:{...jobs.ci,attempts:[{status:"failed"}]}},reviews).blockers.length);
  assert.ok(evaluate([item],"v1",{...jobs,ci:{...jobs.ci,suites:{fixture:"skipped"}}},reviews).blockers.length);
  for (const status of ["unrun","blocked","failed","flaky","skipped"]) {
    assert.equal(worst([status,"passed"]),status);
    assert.ok(evaluate([item],"v1",{...jobs,ci:{...jobs.ci,status}},reviews).blockers.length);
  }
});

test("VERIFY-030: a passing job requires its original supporting file", t => {
  const dir = mkdtempSync(join(tmpdir(),"anya-evidence-"));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const raw = join(dir,"ci-run.json");
  const record = {job:"ci",revision:"v1",run:"fixture",attempt:1,status:"passed",suites:{}};
  writeFileSync(raw,JSON.stringify(record));
  writeFileSync(join(dir,"ci.json"), JSON.stringify({...record,evidence:"ci-run.json",sha256:digest(raw)}));
  assert.equal(loadJob("ci",dir).status,"passed");
  writeFileSync(raw,"Different run");
  assert.equal(loadJob("ci",dir).status,"blocked");
  rmSync(raw);
  assert.equal(loadJob("ci",dir).status,"blocked");
});
