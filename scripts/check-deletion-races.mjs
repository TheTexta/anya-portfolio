// Exercise actual PostgreSQL row-lock waits, not just sequential PGlite calls.
// No host mounts, network, configured DB credentials, port or existing database.
import { execFile, execFileSync, spawn } from "node:child_process";
import { promisify } from "node:util";
import { readFileSync, readdirSync } from "node:fs";
import { once } from "node:events";
import assert from "node:assert/strict";

const name = `anya-removal-test-${process.pid}-${Date.now()}`;
const docker = (...args) => execFileSync("docker", args, { encoding: "utf8" });
const args = ["exec", "-i", name, "psql", "-XAtq", "-v", "ON_ERROR_STOP=1", "-U", "postgres"];
const sql = input => execFileSync("docker", args, { input, encoding: "utf8" }).trim();
const editor = "00000000-0000-4000-8000-000000000001";
const category = "00000000-0000-4000-8000-000000000101";
const post = "00000000-0000-4000-8000-000000000201";
const image = "00000000-0000-4000-8000-000000000301";
const save = `select anya_work_save_post('${post}', 0, 'Draft', '${category}',
  '[{"type":"image","assetId":"${image}","alt":"Test"}]');`;
const reserve = `select anya_reserve_removal('image','${image}','2026-12-01',
  '{"scope":"fixture","files":[{"hash":"${"a".repeat(64)}"},{}]}');`;
const remove = `select anya_work_delete_post('${post}',0,'draft');`;
const publish = `select anya_work_begin_publication('${post}',0,'publish',gen_random_uuid());`;

async function race(first, second, reason) {
  const winner = spawn("docker", args);
  const ready = once(winner.stdout, "data", { signal: AbortSignal.timeout(5000) });
  const exit = once(winner, "exit");
  winner.stdin.write(`set role service_role; begin; ${first}\n`);
  try {
    await ready;
    const loser = spawn("docker", args);
    const lost = once(loser, "exit");
    let errors = "";
    loser.stderr.on("data", data => { errors += data; });
    loser.stdin.end(`set application_name = 'competing-editor'; set role service_role; ${second}`);
    await promisify(execFile)("docker", [...args, "-c", `do $$ declare deadline timestamptz := clock_timestamp() + interval '1 second';
      begin loop
        perform pg_stat_clear_snapshot();
        exit when exists(select from pg_stat_activity where application_name='competing-editor' and wait_event_type='Lock');
        if clock_timestamp() > deadline then raise exception 'Expected a competing lock wait'; end if;
        perform pg_sleep(0.01);
      end loop; end $$;`]).catch(error => { throw new Error(errors || error.message); });
    winner.stdin.end("commit;\n");
    assert.equal((await exit)[0], 0);
    assert.notEqual((await lost)[0], 0);
    assert.match(errors, reason);
  } finally { if (!winner.stdin.writableEnded) winner.stdin.end("rollback;\n"); }
}

docker("run", "--pull=never", "--detach", "--rm", "--name", name, "--network", "none",
  "--tmpfs", "/var/lib/postgresql/data", "-e", "POSTGRES_HOST_AUTH_METHOD=trust", "postgres:15-alpine");
try {
  docker("exec", name, "sh", "-c", "for n in $(seq 1 60); do pg_isready -h 127.0.0.1 -U postgres >/dev/null && exit 0; sleep 1; done; exit 1");
  sql(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
    insert into auth.users values ('${editor}');`);
  const dir = new URL("../supabase/migrations/", import.meta.url);
  for (const file of readdirSync(dir).filter(f => f.endsWith(".sql")).sort()) sql(readFileSync(new URL(file, dir)));
  sql(`set role service_role; select anya_work_create_post('${post}','draft','Draft','${category}','${editor}');
    insert into anya_work_assets values ('${image}', 'image','work/images/${image}.webp','${"a".repeat(64)}',
      100,'image/webp','${editor}','2026-12-01');`);
  await race(reserve, save, /Unknown asset/);
  await race(remove, publish, /Post not found/);
  // A second pair of fresh IDs exercises both reverse lock orders.
  const newIds = text => text.replaceAll(post, post.slice(0, -1) + "2").replaceAll(image, image.slice(0, -1) + "2");
  sql(newIds(`set role service_role; select anya_work_create_post('${post}','draft-2','Draft','${category}','${editor}');
    insert into anya_work_assets values ('${image}', 'image','work/images/${image}.webp','${"a".repeat(64)}',
      100,'image/webp','${editor}','2026-12-01');`));
  await race(newIds(save), newIds(reserve), /in use/);
  await race(newIds(publish).replace(",0,", ",1,"), newIds(remove).replace(",0,'draft'", ",1,'draft-2'"), /Publication in progress/);
  console.log("Postgres 15: all four competing editor lock orders passed.");
} finally { docker("stop", "-t", "2", name); }
