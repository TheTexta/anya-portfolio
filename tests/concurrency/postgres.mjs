import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";

export async function database(t, editor, beforeMigration) {
  const dir = mkdtempSync(join(tmpdir(), "anya-"));
  const env = { PATH: process.env.PATH, LC_ALL: "C" };
  const run = (name, ...args) => execFileSync(name, args, { cwd: dir, env, stdio: "pipe" });
  let started = false;
  const clients = [];
  t.after(async () => {
    await Promise.all(clients.map(client => client.end()));
    if (started) run("pg_ctl", "-D", "data", "-m", "fast", "-w", "stop");
    rmSync(dir, { recursive: true, force: true });
  });
  run("initdb", "-D", "data", "-U", "fixture", "--no-sync", "-A", "trust", "-E", "UTF8");
  // PostgreSQL resolves the socket directory relative to the data directory.
  run("pg_ctl", "-D", "data", "-l", "server.log", "-o", "-h '' -k .", "-w", "start");
  started = true;
  async function connect() {
    const client = new pg.Client({
      user: "fixture", host: join(dir, "data"), port: 5432, database: "postgres",
      ssl: false, connectionTimeoutMillis: 5000, statement_timeout: 10000,
    });
    await client.connect();
    clients.push(client);
    return client;
  }
  const admin = await connect();
  await admin.query(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema public, auth to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated, service_role;
  `);
  await admin.query("insert into auth.users values ($1)", [editor]);
  const migrations = "supabase/migrations";
  for (const name of readdirSync(migrations).filter(name => name.endsWith(".sql")).sort()) {
    await beforeMigration?.(admin, name);
    await admin.query(readFileSync(join(migrations, name), "utf8"));
  }
  await admin.query("insert into private.anya_portfolio_editors(user_id) values ($1)", [editor]);
  await admin.query(readFileSync("tests/fixtures/cms-membership.sql", "utf8"));
  await admin.query("insert into private.cms_memberships values ('anya', $1, 'active')", [editor]);
  const left = await connect();
  const right = await connect();
  for (const client of [left, right]) await client.query("set role service_role");
  return { admin, left, right };
}
