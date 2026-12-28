import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { database } from "./postgres.mjs";

function rpc(client, name, ...values) {
  const args = values.map((_, i) => `$${i + 1}`);
  return client.query(`select public.${name}(${args}) as result`, values).then(({ rows }) => rows[0].result);
}

test("CMS-013/015: direct saves, restores and publication reject links that expand beyond the browser limit", async t => {
  const editor = randomUUID();
  const { admin, left } = await database(t, editor);
  await left.query("set role authenticated");
  await left.query("select set_config('request.jwt.claim.sub', $1, false)", [editor]);
  const initial = await rpc(left, "anya_homepage_get");
  const catalogue = await rpc(left, "anya_homepage_catalogue_revision");
  const origin = "https://example.test";
  const linked = href => ({
    ...initial.draft.document, segments:[{text:"Story",linkId:"story"}],
    links:[{id:"story",href,title:"Story",summary:"",image:null,imageAlt:""}],
  });
  let revision = initial.draft.revision;
  for (const href of [`${origin}?`.padEnd(2048,"a"), `${origin}/${'"'.repeat(700)}`, `${origin}/?${"'".repeat(700)}`,
    `${origin}/#${"`".repeat(700)}`, `${origin}/${"é".repeat(350)}`, `${origin}/${"^".repeat(700)}`,
    `${origin}/${"|".repeat(700)}`, "https://0x/".padEnd(2048,"a"), "https://08.0.0.1/",
    "https://[1::2:3:4:5:6:7]/".padEnd(2048,"a"), "https://[0:0:1::1:2:3]/".padEnd(2048,"a"),
    "https://[::ffff:0001:0002]/"]) {
    assert.ok(href.length <= 2048);
    const invalid = {code:"22023"};
    await assert.rejects(rpc(left,"anya_homepage_save",revision,linked(href)),invalid);
    await admin.query(`insert into private.anya_homepage_history(revision,document,base_published_revision)
      values($1,$2,$3)`,[++revision,linked(href),initial.published.revision]);
    await assert.rejects(rpc(left,"anya_homepage_restore",revision,revision),invalid);
    await assert.rejects(rpc(left,"anya_homepage_publish_reviewed",revision,initial.published.revision,catalogue),invalid);
    assert.deepEqual((await rpc(left,"anya_homepage_get")).published,initial.published);
  }
  for (const address of ["::1","::ffff:101:101","::101:101","1:0:2:3:4:5:6:7"]) {
    const href = new URL(`https://[${address}]/`).href.padEnd(2048,"z");
    const saved = await rpc(left,"anya_homepage_save",revision,linked(href));
    assert.equal(saved.draft.document.links[0].href,href);
    revision = saved.draft.revision;
  }
  const valid = new URL(`${origin}/é?name='story'#anchor`).href.padEnd(2048,"z");
  const saved = await rpc(left,"anya_homepage_save",revision,linked(valid));
  assert.equal(saved.draft.document.links[0].href,valid);
  const result = await rpc(left,"anya_homepage_publish_reviewed",saved.draft.revision,initial.published.revision,catalogue);
  assert.equal(result.published.document.links[0].href,valid);
});

test("CMS-011: only the server can attest the exact international hostname before a signed-in write", async t => {
  const editor = randomUUID();
  const { admin, left: member, right: server } = await database(t, editor);
  await member.query("set role authenticated");
  await member.query("select set_config('request.jwt.claim.sub', $1, false)", [editor]);
  const initial = await rpc(member, "anya_homepage_get");
  const catalogue = await rpc(member, "anya_homepage_catalogue_revision");
  const document = host => ({
    ...initial.draft.document, segments: [{ text: "Books", linkId: "books" }],
    links: [{ id: "books", href: `https://${host}/`, title: "Books", summary: "", image: null, imageAlt: "" }],
  });
  const verified = new URL("https://bücher.example").hostname;
  const save = host => rpc(member, "anya_homepage_save", initial.draft.revision, document(host));
  const required = { code: "PT428" };
  await assert.rejects(save(verified), required);
  for (const client of [member, server]) {
    await assert.rejects(client.query("select * from private.anya_homepage_idn_hosts"), { code: "42501" });
  }
  await assert.rejects(rpc(member, "anya_homepage_attest_hosts", [verified]), { code: "42501" });
  for (let i = 0; i < 2; i++) await rpc(server, "anya_homepage_attest_hosts", [verified]);
  await assert.rejects(save(`other.${verified}`), required);
  await assert.rejects(save("xn--abc.com"), required);
  const saved = await save(verified);
  const live = await rpc(member, "anya_homepage_publish_reviewed", saved.draft.revision, initial.published.revision, catalogue);
  assert.equal(live.published.document.links[0].href, `https://${verified}/`);
  const revision = live.draft.revision + 1;
  await admin.query(`insert into private.anya_homepage_history(revision,document,base_published_revision)
    values($1,$2,$3)`, [revision, document("xn--.com"), live.published.revision]);
  await assert.rejects(rpc(member, "anya_homepage_restore", revision, revision), required);
  await assert.rejects(rpc(member, "anya_homepage_publish_reviewed", revision, live.published.revision, catalogue), required);
  const restored = await rpc(member, "anya_homepage_restore", revision, saved.draft.revision);
  assert.deepEqual(restored.published, live.published);
  assert.equal(restored.draft.document.links[0].href, `https://${verified}/`);
});

test("CMS-029: published usage survives six newer private placements and disappears on withdrawal", async t => {
  const editor = randomUUID(), post = randomUUID(), image = randomUUID(), operation = randomUUID();
  const { left } = await database(t, editor);
  const [{id:category}] = (await rpc(left,"anya_work_get_categories")).categories;
  await left.query(`insert into public.anya_work_assets(id,kind,storage_key,sha256,size,content_type,created_by)
    values ($1,'image',$2,$3,100,'image/webp',$4)`,[image,`work/images/${image}.webp`,"a".repeat(64),editor]);
  await rpc(left,"anya_work_create_post",post,"still","First",category,editor);
  const blocks = JSON.stringify([{type:"image",assetId:image,alt:"Stage"}]);
  const save = n => rpc(left,"anya_work_save_post",post,n,`Title ${n}`,category,blocks);
  const inspect = async () => (await rpc(left,"anya_inspect_uploads","image",0,image))[0];
  await save(0);
  const review = await rpc(left,"anya_work_review_snapshot");
  const pair = [review.publishedRevision,review.catalogueRevision];
  await rpc(left,"anya_work_begin_reviewed_publication",post,1,operation,...pair);
  await rpc(left,"anya_work_finish_reviewed_publication",operation,blocks,...pair);
  for (let revision = 2; revision < 8; revision++) await save(revision);
  const item = await inspect();
  assert.equal(item.locations.length,6);
  assert.ok(item.locations.every(location => location.visibility !== "published"));
  assert.equal(item.usedInPublishedProject,true);
  const withdrawal = randomUUID();
  await rpc(left,"anya_work_begin_publication",post,8,"unpublish",withdrawal);
  await rpc(left,"anya_work_finish_publication",withdrawal,"[]");
  assert.equal((await inspect()).usedInPublishedProject,false);
});

test("publication RPCs keep legacy withdrawal but refuse unreviewed publication", async t => {
  const editor = randomUUID(), post = randomUUID(), oldPublish = randomUUID(), withdrawal = randomUUID();
  const { admin, left: member, right: service } = await database(t, editor, async (client, name) => {
    if (name !== "20261227000400_anya_publication_reviews.sql") return;
    const [{ id: category }] = (await rpc(client, "anya_work_get_categories")).categories;
    await rpc(client, "anya_work_create_post", post, "legacy-operation", "Legacy operation", category, editor);
    await rpc(client, "anya_work_begin_publication", post, 0, "publish", oldPublish);
  });
  const { publishedRevision, catalogueRevision } = await rpc(service, "anya_work_review_snapshot");
  const review = [publishedRevision, catalogueRevision];
  assert.equal(await rpc(service, "anya_work_touch_publication", randomUUID()), false);
  await assert.rejects(rpc(service, "anya_work_finish_publication", oldPublish, "[]"), { code: "PT412" });
  await assert.rejects(rpc(service, "anya_work_touch_publication", oldPublish), { code: "PT412" });
  await assert.rejects(rpc(service, "anya_work_touch_reviewed_publication", oldPublish, ...review), { code: "PT412" });
  await assert.rejects(rpc(service, "anya_work_finish_reviewed_publication", oldPublish, "[]", ...review), { code: "PT412" });
  await rpc(service, "anya_work_abort_publication", oldPublish);
  await assert.rejects(rpc(service, "anya_work_begin_publication", post, 0, "publish", randomUUID()), { code: "PT412" });
  const reviewed = randomUUID();
  await rpc(service, "anya_work_begin_reviewed_publication", post, 0, reviewed, ...review);
  assert.equal(await rpc(service, "anya_work_touch_reviewed_publication", reviewed, ...review), true);
  await rpc(service, "anya_work_finish_reviewed_publication", reviewed, "[]", ...review);
  assert.equal((await admin.query("select * from public.anya_work_published_posts")).rowCount, 1);
  await rpc(service, "anya_work_begin_publication", post, 1, "unpublish", withdrawal);
  assert.equal(await rpc(service, "anya_work_touch_publication", withdrawal), true);
  assert.equal((await rpc(service, "anya_work_finish_publication", withdrawal, "[]")).revision, 2);
  assert.equal((await admin.query("select * from public.anya_work_published_posts")).rowCount, 0);

  await member.query("set role authenticated");
  await member.query("select set_config('request.jwt.claim.sub', $1, false)", [editor]);
  for (const role of ["authenticated", "anon"]) {
    await member.query(`set role ${role}`);
    await assert.rejects(rpc(member, "anya_work_begin_reviewed_publication", post, 2, randomUUID(), 0, "0"), { code: "42501" });
    await assert.rejects(rpc(member, "anya_work_touch_reviewed_publication", oldPublish, 0, "0"), { code: "42501" });
    await assert.rejects(rpc(member, "anya_work_finish_reviewed_publication", oldPublish, "[]", 0, "0"), { code: "42501" });
  }
});

test("CMS-015/CMS-027: homepage and project commits invalidate a concurrent publication review", async t => {
  const editor = randomUUID(), project = randomUUID();
  const { admin, left: homepage, right: work } = await database(t, editor);
  await homepage.query("set role authenticated");
  await homepage.query("select set_config('request.jwt.claim.sub', $1, false)", [editor]);
  const a = (name, ...values) => rpc(homepage, name, ...values);
  const b = (name, ...values) => rpc(work, name, ...values);
  async function commitWhileReviewWaits(writer, reviewer, commitReview) {
    const rejected = assert.rejects(commitReview(), { code: "PT412" });
    const deadline = Date.now() + 5000;
    let waiting = false;
    while (!waiting && Date.now() < deadline) {
      const { rows } = await admin.query("select $1 = any(pg_blocking_pids($2)) as waiting", [writer.processID, reviewer.processID]);
      waiting = rows[0].waiting;
    }
    await writer.query("commit");
    await rejected;
    assert.ok(waiting, "confirmation must wait on the writer's transaction");
  }
  const snapshot = () => b("anya_work_review_snapshot");
  const save = (state, text) => a("anya_homepage_save", state.draft.revision,
    { ...state.draft.document, links: [], segments: [{ text }] });
  const publish = (state, review) => a("anya_homepage_publish_reviewed",
    state.draft.revision, state.published.revision, review.catalogueRevision);
  const begin = (operation, review) => b("anya_work_begin_reviewed_publication",
    project, 0, operation, review.publishedRevision, review.catalogueRevision);
  const touch = (operation, review) => b("anya_work_touch_reviewed_publication",
    operation, review.publishedRevision, review.catalogueRevision);
  const finish = (operation, review) => b("anya_work_finish_reviewed_publication",
    operation, "[]", review.publishedRevision, review.catalogueRevision);
  const [{ id: category }] = (await b("anya_work_get_categories")).categories;
  await b("anya_work_create_post", project, "reviewed-project", "Reviewed project", category, editor);
  const firstDraft = await save(await a("anya_homepage_get"), "First reviewed biography.");
  await assert.rejects(a("anya_homepage_publish", firstDraft.draft.revision, firstDraft.published.revision), { code: "42501" });
  await assert.rejects(a("anya_publish_portfolio", firstDraft.draft.document, firstDraft.published.revision), { code: "40001" });
  const beforeFirstCommit = await snapshot();
  assert.equal(await a("anya_homepage_catalogue_revision"), beforeFirstCommit.catalogueRevision);
  const firstAttempt = randomUUID();
  await begin(firstAttempt, beforeFirstCommit);
  await homepage.query("begin");
  const first = await publish(firstDraft, beforeFirstCommit);
  await commitWhileReviewWaits(homepage, work, () => finish(firstAttempt, beforeFirstCommit));
  const afterHomepageCommit = await snapshot();
  assert.notEqual(afterHomepageCommit.publishedRevision, beforeFirstCommit.publishedRevision);
  assert.equal(afterHomepageCommit.catalogueRevision, beforeFirstCommit.catalogueRevision);
  await assert.rejects(touch(firstAttempt, afterHomepageCommit), { code: "PT412" });
  await assert.rejects(finish(firstAttempt, afterHomepageCommit), { code: "PT412" });
  await b("anya_work_abort_publication", firstAttempt);

  const secondAttempt = randomUUID();
  await begin(secondAttempt, afterHomepageCommit);
  await admin.query("update public.anya_work_categories set id=id where id=$1", [category]);
  const afterCatalogueCommit = await snapshot();
  assert.equal(afterCatalogueCommit.publishedRevision, afterHomepageCommit.publishedRevision);
  assert.notEqual(afterCatalogueCommit.catalogueRevision, afterHomepageCommit.catalogueRevision);
  for (const review of [afterHomepageCommit, afterCatalogueCommit]) {
    await assert.rejects(touch(secondAttempt, review), { code: "PT412" });
    await assert.rejects(finish(secondAttempt, review), { code: "PT412" });
  }
  await b("anya_work_abort_publication", secondAttempt);
  assert.equal((await admin.query("select slug from public.anya_work_published_posts")).rowCount, 0);

  const secondDraft = await save(first, "Second reviewed biography.");
  const beforeSecondCommit = await snapshot();
  const currentAttempt = randomUUID();
  await begin(currentAttempt, beforeSecondCommit);
  await work.query("begin");
  await finish(currentAttempt, beforeSecondCommit);
  await commitWhileReviewWaits(work, homepage, () => publish(secondDraft, beforeSecondCommit));
  const current = await a("anya_homepage_get");
  assert.deepEqual(current.published, first.published);
  assert.deepEqual(current.draft, secondDraft.draft);
  assert.deepEqual((await admin.query("select slug, operation_id from public.anya_work_published_posts")).rows,
    [{ slug: "reviewed-project", operation_id: currentAttempt }]);
  const final = await publish(secondDraft, await snapshot());
  assert.deepEqual(final.published.document.segments, secondDraft.draft.document.segments);
  await assert.rejects(a("anya_publish_portfolio", { ...final.published.document, segments: [{text:"Unreviewed"}] },
    final.published.revision), { code: "40001" });
  assert.deepEqual((await a("anya_homepage_get")).published, final.published);
  const compatible = await a("anya_publish_portfolio", final.published.document, final.published.revision);
  assert.equal(compatible.revision, final.published.revision + 1);
});
