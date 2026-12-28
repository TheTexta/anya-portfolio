import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { database } from "./postgres.mjs";

function rpc(client, name, ...values) {
  const args = values.map((_, i) => `$${i + 1}`);
  return client.query(`select public.${name}(${args}) as result`, values).then(({rows}) => rows[0].result);
}

test("independent writers cannot replace a newer draft, delete referenced media or edit during publication", async t => {
  const editor = randomUUID();
  const {admin, left, right} = await database(t, editor);
  const a = (name, ...values) => rpc(left, name, ...values);
  const b = (name, ...values) => rpc(right, name, ...values);
  async function race(first, second, expected) {
    await left.query("begin");
    await first();
    const rejected = assert.rejects(second(), expected);
    const deadline = Date.now() + 5000;
    let waiting = false;
    while (!waiting && Date.now() < deadline) {
      const {rows} = await admin.query("select $1 = any(pg_blocking_pids($2)) as waiting", [left.processID, right.processID]);
      waiting = rows[0].waiting;
    }
    await left.query("commit");
    await rejected;
    assert.ok(waiting, "second session must actually wait on the first transaction");
  }
  const post = randomUUID();
  const image = randomUUID();
  const [{id: category}] = (await a("anya_work_get_categories")).categories;
  await a("anya_work_create_post", post, "race-test", "First", category, editor);
  await race(
    () => a("anya_work_save_post", post, 0, "Winner", category, "[]"),
    () => b("anya_work_save_post", post, 0, "Stale", category, "[]"),
    /Revision conflict/,
  );
  await left.query(`insert into public.anya_work_assets(id, kind, storage_key, sha256, size, content_type, created_by)
    values ($1, 'image', $2, repeat('a',64), 100, 'image/webp', $3)`, [image, `work/images/${image}.webp`, editor]);
  const [file] = await a("anya_inspect_uploads", "image", 0, image);
  const blocks = JSON.stringify([{type: "image", assetId: image, alt: "Race fixture"}]);
  await race(
    () => a("anya_work_save_post", post, 1, "With image", category, blocks),
    () => b("anya_reserve_removal", "image", image, file.createdAt, "{}"),
    /Media in use/,
  );
  const retired = randomUUID();
  await left.query(`insert into public.anya_work_assets(id, kind, storage_key, sha256, size, content_type, created_by)
    values ($1, 'image', $2, repeat('a',64), 100, 'image/webp', $3)`, [retired, `work/images/${retired}.webp`, editor]);
  const [unused] = await a("anya_inspect_uploads", "image", 0, retired);
  const inventory = JSON.stringify({ scope: "fixture", files: [{ hash: "a".repeat(64) }, { hash: "b".repeat(64) }] });
  await race(
    () => a("anya_reserve_removal", "image", retired, unused.createdAt, inventory),
    () => b("anya_work_save_post", post, 2, "Removed image", category, blocks.replace(image, retired)),
    /Unknown asset/,
  );
  assert.deepEqual((await right.query("select blocks from public.anya_work_posts where id=$1", [post])).rows[0].blocks,
    JSON.parse(blocks));
  const publication = randomUUID();
  const { publishedRevision, catalogueRevision } = await a("anya_work_review_snapshot");
  await race(
    () => a("anya_work_begin_reviewed_publication", post, 2, publication, publishedRevision, catalogueRevision),
    () => b("anya_work_save_post", post, 2, "Overwritten", category, "[]"),
    /Publication in progress/,
  );
  await a("anya_work_abort_publication", publication);
  assert.deepEqual((await left.query("select title, revision from public.anya_work_posts")).rows,
    [{title: "With image", revision: 2}]);
  assert.equal((await right.query("select * from public.anya_work_published_posts")).rowCount, 0);

  const pdf = randomUUID(), replacement = randomUUID();
  for (const id of [pdf,replacement]) await registerPdf(left, id, editor);
  for (const client of [left,right]) {
    await client.query("set role authenticated");
    await client.query("select set_config('request.jwt.claim.sub',$1,false)", [editor]);
  }
  const initial = await a("anya_homepage_get");
  const draft = {version:1,segments:[{text:"Unrelated private biography"}], links:[]};
  const revision = initial.draft.revision;
  await race(
    () => a("anya_homepage_save", revision, draft),
    () => b("anya_homepage_restore", revision, revision),
    /revision conflict/i,
  );
  const before = await b("anya_homepage_get");
  assert.deepEqual(before.draft.document.segments, draft.segments);
  assert.deepEqual(before.published, initial.published);
  const contact = {message:"My résumé, email and LinkedIn.",email:"editor@example.test",linkedin:"https://www.linkedin.com/in/fixture/"};
  const versions = [before.draft.revision, before.published.revision];
  await left.query("set role service_role");
  await race(
    () => a("anya_homepage_resume", ...versions, contact, pdf, editor),
    () => b("anya_homepage_publish_reviewed", ...versions, catalogueRevision),
    /revision conflict/i,
  );
  const first = await b("anya_homepage_get");
  await race(
    () => a("anya_homepage_resume", first.draft.revision, first.published.revision, null, replacement, editor),
    () => b("anya_homepage_publish_reviewed", first.draft.revision, first.published.revision, catalogueRevision),
    /revision conflict/i,
  );
  const after = await b("anya_homepage_get");
  assert.deepEqual(after.draft.document, first.draft.document);
  assert.deepEqual(after.published.document, first.published.document);
  assert.equal(after.hasResume, true);
  await admin.query("set role anon");
  assert.deepEqual(await rpc(admin,"anya_live_resume"), {id:replacement,size:100,revision:after.published.revision});
  await assert.rejects(admin.query("select * from public.anya_work_resume"), {code:"42501"});
  await admin.query("reset role");
  assert.deepEqual(after.published.document.contact, contact);
  assert.deepEqual(after.published.document.segments, initial.published.document.segments);
  assert.deepEqual(after.draft.document.segments, draft.segments);
  await race(
    () => a("anya_homepage_resume", after.draft.revision, after.published.revision,
      {...contact,message:"My email and LinkedIn."},null,editor),
    () => b("anya_homepage_save", after.draft.revision, draft),
    /revision conflict/i,
  );
  const withdrawn = await b("anya_homepage_get");
  assert.equal(withdrawn.hasResume, false);
  await admin.query("set role anon");
  assert.equal(await rpc(admin,"anya_live_resume"), null);
  assert.deepEqual(withdrawn.published.document.segments, initial.published.document.segments);
  assert.deepEqual(withdrawn.draft.document.segments, draft.segments);
  await admin.query("reset role");
  await left.query("reset role");
  await race(
    async () => {
      await left.query("select pg_advisory_xact_lock(hashtextextended('cms-membership:anya:' || $1::uuid::text, 0))", [editor]);
      await left.query("update private.cms_memberships set state='revoked' where user_id=$1 and project='anya'", [editor]);
    },
    () => b("anya_homepage_publish_reviewed", withdrawn.draft.revision, withdrawn.published.revision, catalogueRevision),
    /editor access required/,
  );
});

async function registerPdf(client, id, editor) {
  await client.query(`insert into public.anya_work_assets(id, kind, storage_key, sha256, size, content_type, created_by)
    values ($1, 'pdf', $2, repeat('b',64), 100, 'application/pdf', $3)`, [id, `work/resumes/${id}.pdf`, editor]);
}

test("CMS-033/VERIFY-023: homepage and résumé follow current Anya membership even when the rollback list disagrees", async t => {
  const former = randomUUID(), current = randomUUID();
  const { admin, left: actor, right: server } = await database(t, former);
  await admin.query("insert into auth.users values ($1)", [current]);
  await admin.query("update private.cms_memberships set state='revoked' where user_id=$1", [former]);
  await admin.query("insert into private.cms_memberships values ('anya',$1,'active'), ('elliot',$2,'active')", [current,former]);
  await actor.query("set role authenticated");
  const signIn = user => actor.query("select set_config('request.jwt.claim.sub',$1,false)", [user]);
  const call = (name, ...args) => rpc(actor, name, ...args);
  await signIn(former);
  const denied = {code:"42501"};
  assert.equal(await call("anya_is_editor"),false);
  await assert.rejects(call("anya_homepage_get"),denied);
  await assert.rejects(call("anya_homepage_history"),denied);
  await assert.rejects(call("anya_homepage_history_version",0),denied);
  await assert.rejects(call("anya_homepage_catalogue_revision"),denied);
  await assert.rejects(call("anya_homepage_save",0,{}),denied);
  await assert.rejects(call("anya_homepage_restore",0,0),denied);
  await assert.rejects(call("anya_homepage_publish_reviewed",0,0,"0"),denied);
  await assert.rejects(call("anya_publish_portfolio",{},0),denied);
  await signIn(current);
  assert.equal(await call("anya_is_editor"),true);
  const initial = await call("anya_homepage_get");
  assert.equal((await call("anya_homepage_history")).versions[0].revision,initial.draft.revision);
  assert.deepEqual(await call("anya_homepage_history_version",initial.draft.revision),initial.draft);
  const draft = await call("anya_homepage_save",initial.draft.revision,
    {...initial.draft.document, links:[], segments:[{text:"New editor."}]});
  const live = await call("anya_homepage_publish_reviewed",draft.draft.revision,
    draft.published.revision,await call("anya_homepage_catalogue_revision"));
  assert.deepEqual(live.published.document.segments,[{text:"New editor."}]);
  const contact = {message:"My résumé, email and LinkedIn.",email:"editor@example.test",linkedin:"https://www.linkedin.com/in/fixture/"};
  const upload = async user => {
    const pdf = randomUUID();
    await registerPdf(server,pdf,user);
    return rpc(server,"anya_homepage_resume",live.draft.revision,live.published.revision,contact,pdf,user);
  };
  await assert.rejects(upload(former),denied);
  assert.equal((await upload(current)).hasResume,true);
  await assert.rejects(server.query("select * from private.cms_memberships"),denied);
});

test("RESUME-004: legacy Contact requires explicit placement before replacing a published file", async t => {
  const editor = randomUUID(), old = randomUUID(), replacement = randomUUID();
  const contact = {message:"My email and LinkedIn.",email:"editor@example.test",linkedin:"https://www.linkedin.com/in/fixture/"};
  const {admin, left, right} = await database(t, editor, async (client, name) => {
    if (!name.startsWith("20261227000100")) return;
    await registerPdf(client, old, editor);
    await client.query("update public.anya_portfolio_content set document = jsonb_set(document, '{contact}', $1)", [contact]);
    await client.query("insert into public.anya_work_resume(id, asset_id) values (true, $1)", [old]);
  });
  await registerPdf(left, replacement, editor);
  const { catalogueRevision } = await rpc(left, "anya_work_review_snapshot");
  await right.query("set role authenticated");
  await right.query("select set_config('request.jwt.claim.sub',$1,false)", [editor]);
  const before = await rpc(right, "anya_homepage_get");
  assert.equal(before.hasResume,true);
  assert.deepEqual(before.published.document.contact, contact);
  await assert.rejects(rpc(left, "anya_homepage_resume", before.draft.revision, before.published.revision, null, replacement, editor), /résumé/);
  assert.equal((await rpc(admin,"anya_live_resume")).id,old);
  const reviewed = {...before.draft.document, contact:{...contact,message:"My résumé, email and LinkedIn."}};
  const saved = await rpc(right, "anya_homepage_save", before.draft.revision, reviewed);
  const live = await rpc(right, "anya_homepage_publish_reviewed", saved.draft.revision, before.published.revision, catalogueRevision);
  const after = await rpc(left, "anya_homepage_resume", live.draft.revision, live.published.revision, null, replacement, editor);
  assert.deepEqual(after.published.document,reviewed);
  assert.equal((await rpc(admin,"anya_live_resume")).id,replacement);
});
