import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import pg from "pg";
import { database } from "./postgres.mjs";

function rpc(client, name, ...values) {
  const args = values.map((_, i) => `$${i + 1}`);
  return client.query(`select public.${name}(${args}) as result`, values).then(({ rows }) => rows[0].result);
}

async function connectVideoService(t, admin) {
  await admin.query("create role anya_video_service login noinherit");
  const client = new pg.Client({
    user: "anya_video_service", host: admin.host, port: admin.port, database: admin.database,
    ssl: false, connectionTimeoutMillis: 5000, statement_timeout: 10000,
  });
  await client.connect();
  t.after(() => client.end());
  return client;
}

async function isLive(client, film, reference) {
  const { rows } = await client.query("select anya_delivery.is_live($1, $2, $3) as live",
    [film.video, film.generation, reference]);
  return rows[0].live;
}

const grantUsage = "grant usage on schema anya_delivery to anya_video_service";
const grantExecute = "grant execute on function anya_delivery.is_live(uuid, uuid, text) to anya_video_service";
const film = () => ({ video: randomUUID(), generation: randomUUID() });
const block = ({ video }) => ({ type: "video", videoId: video });
const playback = ({ video, generation }) => `https://media.example.test/public/anya/${video}/${generation}/master.m3u8`;

test("VERIFY-023: committed film authority is callable only by the manually granted login", async t => {
  const { admin } = await database(t, randomUUID(), async (client, name) => {
    if (name !== "20261227000500_anya_committed_film_delivery.sql") return;
    await client.query(`
      alter default privileges grant usage on schemas to anon, authenticated, service_role;
      alter default privileges grant execute on functions to anon, authenticated, service_role;
    `);
  });
  const reader = await connectVideoService(t, admin);
  const target = film();
  for (const role of ["anon", "authenticated", "service_role"]) {
    const { rows } = await admin.query(`
      select has_schema_privilege($1, 'anya_delivery', 'usage') as usage,
        has_function_privilege($1, 'anya_delivery.is_live(uuid, uuid, text)', 'execute') as execute
    `, [role]);
    assert.deepEqual(rows, [{ usage: false, execute: false }], role);
  }
  await assert.rejects(isLive(reader, target, "unknown"), { code: "42501" });
  await admin.query(grantUsage);
  await assert.rejects(isLive(reader, target, "unknown"), { code: "42501" });
  await admin.query(grantExecute);
  assert.equal(await isLive(reader, target, "unknown"), false);
  await assert.rejects(reader.query("create table anya_delivery.other (id uuid)"), { code: "42501" });
  for (const table of ["anya_work_posts", "anya_work_video_refs", "anya_work_publications", "anya_work_published_posts"]) {
    await assert.rejects(reader.query(`select * from public.${table}`), { code: "42501" });
  }
});

test("VERIFY-023: film grants follow committed placements through a stale review, replacement and withdrawal", async t => {
  const editor = randomUUID();
  const { admin, left: work, right: homepage } = await database(t, editor);
  const reader = await connectVideoService(t, admin);
  await admin.query(grantUsage);
  await admin.query(grantExecute);
  await homepage.query("set role authenticated");
  await homepage.query("select set_config('request.jwt.claim.sub', $1, false)", [editor]);

  const write = (name, ...args) => rpc(work, name, ...args);
  const editHomepage = (name, ...args) => rpc(homepage, name, ...args);
  const [{ id: category }] = (await write("anya_work_get_categories")).categories;
  const original = film();
  const replacement = film();
  const mismatched = film();
  for (const { video } of [original, replacement, mismatched]) {
    await work.query("insert into public.anya_work_videos (id, created_by) values ($1, $2)", [video, editor]);
  }

  const save = (id, revision, title, films) =>
    write("anya_work_save_post", id, revision, title, category, JSON.stringify(films.map(block)));
  async function draft(slug, films) {
    const id = randomUUID();
    await write("anya_work_create_post", id, slug, slug, category, editor);
    return save(id, 0, slug, films);
  }
  async function prepare({ id, revision }) {
    const { publishedRevision, catalogueRevision } = await write("anya_work_review_snapshot");
    const operation = randomUUID();
    const review = [publishedRevision, catalogueRevision];
    await write("anya_work_begin_reviewed_publication", id, revision, operation, ...review);
    return { operation, reference: `anya-work:${id}:${operation}`, review };
  }
  async function acknowledge({ operation, reference }, target) {
    const { rows } = await work.query(`update public.anya_work_video_refs set synced = true
      where operation_id = $1 and video_id = $2 and desired returning reference`, [operation, target.video]);
    assert.deepEqual(rows, [{ reference }]);
  }
  const finish = ({ operation, review }, blocks) =>
    write("anya_work_finish_reviewed_publication", operation, JSON.stringify(blocks), ...review);
  const publishedBlock = target => ({ ...block(target), playbackUrl: playback(target) });
  const live = (target, { reference }) => isLive(reader, target, reference);

  const stale = await prepare(await draft("stale", [original]));
  assert.equal(await write("anya_work_touch_reviewed_publication", stale.operation, ...stale.review), true);
  assert.equal(await live(original, stale), false, "prepared publication");
  const state = await editHomepage("anya_homepage_get");
  const saved = await editHomepage("anya_homepage_save", state.draft.revision,
    { ...state.draft.document, links: [], segments: [{ text: "Changed while the grant was in flight." }] });
  await editHomepage("anya_homepage_publish_reviewed", saved.draft.revision, ...stale.review);
  await acknowledge(stale, original);
  assert.equal(await live(original, stale), false, "grant acknowledged before commit");
  await assert.rejects(finish(stale, [publishedBlock(original)]), { code: "PT412" });
  assert.deepEqual((await admin.query(`
    select operation.state, ref.desired, ref.synced
    from public.anya_work_publications operation
    join public.anya_work_video_refs ref on ref.operation_id = operation.id
    where operation.id = $1
  `, [stale.operation])).rows, [{ state: "preparing", desired: true, synced: true }]);
  assert.equal(await live(original, stale), false, "rejected review without abort or retirement");

  const primary = await prepare(await draft("primary", [original]));
  await acknowledge(primary, original);
  await work.query("begin");
  const published = await finish(primary, [publishedBlock(original)]);
  assert.equal(await live(original, primary), false, "unfinished transaction");
  await work.query("commit");
  assert.equal(await live(original, primary), true);
  await admin.query("update public.anya_work_video_refs set synced = false where operation_id = $1", [primary.operation]);
  assert.equal(await live(original, primary), false, "missing acknowledgement");
  await acknowledge(primary, original);
  assert.equal(await live(original, stale), false, "stale review while the same film is live elsewhere");
  assert.equal(await live({ ...original, video: replacement.video }, primary), false, "wrong video");
  assert.equal(await live({ ...original, generation: replacement.generation }, primary), false, "wrong generation");
  assert.equal(await isLive(reader, original, `${primary.reference}-other`), false, "wrong reference");
  assert.equal(await isLive(reader, original, "private-preview"), false, "private grant");

  const sharedDraft = await draft("shared", [original, mismatched]);
  const shared = await prepare(sharedDraft);
  await acknowledge(shared, original);
  await acknowledge(shared, mismatched);
  const sharedPost = await finish(shared, [
    publishedBlock(original),
    { ...block(mismatched), playbackUrl: `https://media.example.test/preview?source=${playback(mismatched)}` },
  ]);
  assert.equal(await live(original, shared), true);
  assert.equal(await live(mismatched, shared), false, "a committed ref with a private playback path");

  const update = await prepare(await save(published.id, published.revision, "primary", [replacement]));
  await acknowledge(update, replacement);
  await work.query("begin");
  await finish(update, [publishedBlock(replacement)]);
  assert.equal(await live(original, primary), true, "outgoing placement before replacement commits");
  assert.equal(await live(replacement, update), false);
  await work.query("commit");
  assert.equal(await live(original, primary), false, "replaced reference without retirement");
  assert.equal(await live(replacement, update), true);
  assert.equal(await live(original, shared), true, "independent shared placement after replacement");

  const withdrawal = randomUUID();
  await write("anya_work_begin_publication", sharedPost.id, sharedPost.revision, "unpublish", withdrawal);
  await work.query("begin");
  await write("anya_work_finish_publication", withdrawal, "[]");
  assert.equal(await live(original, shared), true, "withdrawal not yet committed");
  await work.query("commit");
  assert.equal(await live(original, shared), false, "last shared placement withdrawn without retirement");
  assert.equal(await live(original, stale), false);
  assert.equal(await live(replacement, update), true);
});
