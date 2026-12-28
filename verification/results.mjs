import { existsSync, statSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { deliverySuite, digest, json, read, registry, snapshot } from "./requirements.mjs";
import { validateSharedEvidence } from "./shared-evidence.mjs";

export { digest };
export const evidence = ".impeccable/review/verification";
export const required = ["verify", "coverage", "postgres", "browser", "player", "acceptance", "candidates", "visual", "shared", "linux", "ci"];
const states = ["failed", "flaky", "blocked", "skipped", "unrun", "passed"];
export function coverageReductions(summary, baseline) {
  return ["lines", "branches", "functions"].filter(metric => {
    const value = summary.total?.[metric]?.pct;
    const floor = baseline[metric];
    if (![value, floor].every(n => Number.isFinite(n) && n >= 0 && n <= 100))
      throw Error(`Invalid coverage for ${metric}`);
    return value < floor;
  });
}
function supported(record, directory) {
  const path = `${directory}/${record.evidence}`;
  return typeof record.evidence === "string" && basename(path) === record.evidence &&
    existsSync(path) && statSync(path).isFile() && statSync(path).size > 0 && digest(path) === record.sha256;
}

function validSharedHistory(record, directory) {
  if (!Array.isArray(record.attempts)) return false;
  const runs = new Set([record.run]);
  return record.attempts.every((prior,index) => {
    if (!/^shared-[a-zA-Z0-9]+$/.test(prior.run) || runs.has(prior.run) ||
        prior.evidence !== `${prior.run}.json` || !states.includes(prior.status) ||
        typeof prior.detail !== "string" || !prior.detail.trim()) return false;
    runs.add(prior.run);
    if (prior.sha256 === null) return prior.status === "blocked";
    if (!supported(prior,directory)) return false;
    const original = json(`${directory}/${prior.evidence}`);
    return original.job === "shared" && original.revision === record.revision &&
      original.run === prior.run && original.status === prior.status &&
      original.detail === prior.detail && original.attempt === index + 1 &&
      isDeepStrictEqual(original.attempts,record.attempts.slice(0,index));
  });
}

export function loadJob(name, directory = evidence, workspace) {
  const file = `${directory}/${name}.json`;
  if (!existsSync(file)) return {};
  let job;
  try {
    job = json(file);
    if (job.status !== "passed") return job;
    if (basename(file) === job.evidence || !supported(job, directory)) throw Error("Missing or changed supporting evidence");
    const path = `${directory}/${job.evidence}`;
    const external = ["ci","shared","linux"].includes(name);
    const raw = path.endsWith(".jsonl") ? JSON.parse(read(path).trimEnd().split("\n").at(-1)) : json(path);
    const record = external ? raw : raw.verification;
    if (record.job !== name || record.revision !== job.revision || record.status !== "passed" ||
        !Number.isInteger(record.attempt) || record.attempt !== (job.attempts?.length ?? 0) + 1 ||
        !isDeepStrictEqual(record.suites,job.suites) || Object.values(record.suites).some(s => s !== "passed"))
      throw Error("Inconsistent supporting evidence");
    if (external && (typeof record.run !== "string" || !record.run.trim() || record.run !== job.run ||
        !isDeepStrictEqual(record.attempts ?? [],job.attempts ?? []))) throw Error("Inconsistent external run");
    if (name === "shared") {
      if (![job.environment,job.detail].every(value => typeof value === "string" && value.trim()) ||
          job.environment !== record.environment || job.detail !== record.detail ||
          job.evidence !== `${job.run}.json` || !validSharedHistory(record,directory))
        throw Error("Incomplete or conflicting shared job metadata");
      return {...job,sharedRevision:validateSharedEvidence(record,directory,workspace)};
    }
    return job;
  } catch (error) {
    return {...job, status:"blocked", suites:{}, detail:error.message.split(/\r?\n/,1)[0]};
  }
}

export function loadReviews(directory = evidence) {
  const file = `${directory}/reviews.json`;
  if (!existsSync(file)) return {};
  return Object.fromEntries(Object.entries(json(file)).filter(([,review]) =>
    review.evidence !== "reviews.json" && supported(review,directory)));
}

export function attemptStatus(status, attempts = []) {
  if (status !== "passed") return status;
  if (!Array.isArray(attempts)) return "blocked";
  if (attempts.some(run => ["failed","flaky"].includes(run.status))) return "flaky";
  return attempts.some(run => run.status !== "passed") ? "blocked" : "passed";
}

export function missingBrowsers(name, projects) {
  const required = {
    acceptance: {journeys:["chromium","webkit","firefox"],layout:["chromium","webkit","firefox"],accessibility:["chromium","webkit"]},
    candidates: {visual:["visual"],diagnostics:["diagnostics"]},
    visual: {visual:["visual"]},
  };
  return Object.entries(required[name] ?? {}).flatMap(([file, browsers]) =>
    browsers.filter(browser => !projects.has(`${browser}/${file}.spec.ts`)).map(browser => `${browser}/${file}.spec.ts`));
}
export function worst(values) {
  return states.find(state => values.includes(state)) ?? "unrun";
}

function suiteJob(path) {
  if (path === deliverySuite) return "shared";
  if (path === "tests/player/cleanup.test.ts") return "linux";
  if (path.startsWith("tests/e2e/")) return "browser";
  if (path.startsWith("tests/player/")) return "player";
  if (path.startsWith("tests/concurrency/")) return "postgres";
  if (path === "tests/acceptance/visual.spec.ts") return "visual";
  if (path === "tests/acceptance/diagnostics.spec.ts") return "candidates";
  if (path.startsWith("tests/acceptance/")) return "acceptance";
  return "verify";
}

export function evaluate(items, revision, jobs, reviews) {
  const current = {};
  const blockers = [];
  for (const name of required) {
    const job = jobs[name];
    const invalidRecord = job?.status === "blocked" && !job.revision;
    const valid = job?.revision === revision && states.includes(job.status) &&
      [job.environment, job.evidence, job.detail].every(value => typeof value === "string" && value.trim());
    if (valid) {
      const status = job.status === "passed" && Object.values(job.suites ?? {}).some(value => value !== "passed") ?
        "blocked" : attemptStatus(job.status,job.attempts);
      current[name] = {...job,status};
    } else {
      current[name] = invalidRecord ? {status:"blocked",detail:job.detail} :
        {status:"unrun",detail:job?.revision ? "Stale or incomplete evidence" : "No matching run"};
    }
    if (current[name].status !== "passed") blockers.push(`${name}: ${current[name].status}`);
  }
  const suites = {};
  for (const [name,job] of Object.entries(current)) {
    for (const [path, result] of Object.entries(job.suites ?? {})) {
      if (name !== suiteJob(path)) continue;
      suites[path] = result === "passed" ? job.status : result;
    }
  }
  const rows = items.map(item => {
    const review = reviews[item.id];
    const independent = item.id !== "VERIFY-031" || (typeof review?.author === "string" && review.author.trim() &&
      typeof review.reviewer === "string" && !["self",review.author.trim().toLowerCase()].includes(review.reviewer.trim().toLowerCase()));
    const sharedReview = ["VERIFY-020","VERIFY-023","VERIFY-031"].includes(item.id);
    const matchesFleet = !sharedReview || (current.shared.status === "passed" && current.shared.sharedRevision &&
      review?.sharedRevision === current.shared.sharedRevision);
    const accepted = matchesFleet && independent && review?.revision === revision && [review.reviewer, review.environment, review.evidence]
      .every(s => typeof s === "string" && s.trim()) && ["approved", "rejected"].includes(review.result);
    const manual = !item.manual ? "n/a" : accepted ? review.result : "pending";
    const automated = item.tests.length ? worst(item.tests.map(path =>
      states.includes(suites[path]) ? suites[path] : "unrun")) : "n/a";
    const verified = item.implementation === "complete" && ["approved", "n/a"].includes(manual) &&
      ["passed", "n/a"].includes(automated);
    if (item.lifecycle === "active" && !verified) blockers.push(item.id);
    return {...item, manual, automated, verified, review:accepted && item.manual ? review : undefined};
  });
  return {rows, current, blockers};
}

const count = (rows, field, value) => rows.filter(item => item[field] === value).length;
const link = path => `[\`${path}\`](../${path.replaceAll("[","%5B").replaceAll("]","%5D")})`;
export function report(revision, {rows, current, blockers}) {
  const active = rows.filter(row => row.lifecycle === "active");
  const summary = [
    "# Design coverage", "", `Snapshot \`${revision}\`. Generated by \`npm run report\`.`,
    "", `**Release ${blockers.length ? "blocked" : "eligible"}.** ${active.length} active, ${count(rows,"lifecycle","superseded")} superseded, ${count(rows,"lifecycle","retired")} retired.`,
    "", "| Measure | Requirements |", "|---|---:|",
    ...["complete","partial","pending"].map(s => `| Implementation ${s} | ${count(active,"implementation",s)} |`),
    ...states.map(s => `| Mapped suites ${s} | ${count(active,"automated",s)} |`),
     ...["approved","pending","rejected"].map(s => `| Human review ${s} | ${count(active,"manual",s)} |`),
    `| Human review only | ${count(active,"automated","n/a")} |`,
    `| All mapped evidence satisfied | ${count(active,"verified",true)} |`,
    `| Approved limitations | ${active.filter(row => row.exception).length} |`, "",
    "Counts overlap. A passing suite covers the assertions it ran. Partial implementation and pending judgement remain open.",
    "See [manual acceptance](manual-acceptance.md), [release procedure](local-operations.md), and [historical evidence](round-9-evidence.md).",
    "", "## Verification jobs", "", "| Job | Result | Evidence |", "|---|---|---|",
    ...Object.entries(current).map(([k,v]) => `| ${k} | ${v.status} | ${v.detail}${v.evidence ? ` · ${v.environment} · \`${v.evidence}\`` : ""} |`),
    ...Object.entries(current).flatMap(([key,v]) => (v.attempts ?? []).map((attempt, i) =>
      `| ${key} · previous attempt ${i + 1} | ${attempt.status} | ${attempt.detail} · \`${attempt.evidence}\` |`)),
    "", "## Review evidence", "",
    ...active.filter(row => row.review).map(({id,manual,review}) =>
      `- ${id}: ${manual} by ${review.reviewer} · ${review.environment} · \`${review.evidence}\``),
    "Compare candidates with owner-approved references before release. Review the [seven artwork frames](../tests/fixtures/artwork-reference.webp) separately.",
    "The browser job records software WebGL draw times during sustained rendering and scrolling. The candidates job records local navigation timings and contrast. Physical GPU and field performance require independent measurements.",
    "Live verification requires an authorised deployment. This report covers pre-release verification only.",
    "Review [migration order and rollback](work-publishing.md#project-details-and-release-order) before deployment.",
    "", "## Incomplete implementation", "",
    ...active.filter(row => row.implementation !== "complete").map(row =>
      `- [${row.id}](${row.spec.slice(5)}): ${row.criteria} See ${row.sources.map(link).join(", ")}.`),
    "", "## Approved public exceptions", "",
    ...[...new Set(active.map(row => row.exception).filter(Boolean))].map(e =>
      `- ${e.ids.join(", ")}. ${e.criterion}. ${e.scope}. ${e.decision} ${e.impact} ${e.approval} Reconsider when: ${e.revisit}`),
  ];
  const checklist = ["# Manual acceptance", "", `Snapshot \`${revision}\`. Follow the [recording procedure](local-operations.md).`];
  for (const [index, row] of rows.entries()) {
    if (row.round !== rows[index-1]?.round) {
      const heading = `## Round ${row.round}. ${row.title}`;
      summary.push("", heading, "", "| Requirement | Implementation | Suites | Review | Sources and tests |", "|---|---|---|---|---|");
      if (rows.some(other => other.round === row.round && other.lifecycle === "active" && ["pending","rejected"].includes(other.manual)))
        checklist.push("", heading, "");
    }
    const id = `[${row.id}](${row.spec.slice(5)})`;
    summary.push(`| ${id} | ${row.lifecycle === "active" ? row.implementation : row.lifecycle} | ${row.automated} | ${row.manual} | ${[...row.sources,...row.tests].map(link).join(", ")} |`);
    if (row.lifecycle === "active" && ["pending","rejected"].includes(row.manual))
      checklist.push(`- [ ] ${id} ${row.criteria}`);
  }
  writeFileSync("docs/design-coverage.md", summary.join("\n") + "\n");
  writeFileSync("docs/manual-acceptance.md", checklist.join("\n").trimEnd() + "\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const {values} = parseArgs({options:{release:{type:"boolean"}, workspace:{type:"string"}}});
  const revision = snapshot();
  const directory = `${evidence}/${revision}`;
  const jobs = Object.fromEntries(required.map(name => [name, loadJob(name,directory,values.workspace)]));
  const result = evaluate(registry(), revision, jobs, loadReviews(directory));
  report(revision, result);
  console.log(`Release blockers: ${result.blockers.join(", ") || "none"}`);
  if (values.release && result.blockers.length) process.exitCode = 1;
}
