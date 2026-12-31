import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { graphError, instagramStep, thumbnail } from "../lib/instagram.ts";

const blank = { revision: 1, snapshot: null, secret: null };
const target = { accountId: "700" };
const sync = { action: "instagramSync", revision: 2, ...target };
const comments = { action: "instagramComments", revision: 3, ...target, mediaId: "800" };
const timestamp = "2026-12-28T12:00:00Z";
function fixture() {
  const calls = [];
  const token = randomBytes(20).toString("hex"),
    pageToken = randomBytes(20).toString("hex");
  const grant = {
    app_id: "101",
    user_id: "201",
    type: "USER",
    is_valid: true,
    expires_at: Math.floor(Date.now() / 1000) + 4000,
    scopes: [
      "pages_show_list",
      "pages_read_engagement",
      "instagram_basic",
      "instagram_manage_comments",
    ],
  };
  const account = { id: "700", username: "page_test" };
  const post = {
    id: "800",
    owner: { id: "700" },
    timestamp,
    media_type: "IMAGE",
    caption: "रेल सेवा",
    permalink: "https://www.instagram.com/p/abc123/",
    media_url: "https://s.cdninstagram.com/abc?secret=" + token,
  };
  const msg = {
    id: "900",
    text: "कब तक?",
    timestamp,
    media: { id: "800" },
    username: "PRIVATE_AUTHOR",
  };
  const pages = {
    debug_token: { data: grant },
    "me/accounts": {
      data: [{ id: "500", instagram_business_account: account, access_token: pageToken }],
    },
    "700/media": { data: [post, post] },
    "800/comments": {
      data: [
        msg,
        msg,
        { ...msg, id: "901", text: "PNR 1234567890" },
        { ...msg, id: "902", hidden: true },
      ],
    },
  };
  const source = {
    app: "101",
    key: randomBytes(32),
    token,
    async read(path, fields, credential, deadline, after) {
      calls.push([path, after]);
      assert.equal(credential, path.endsWith("/comments") ? pageToken : token);
      assert.ok(deadline > Date.now());
      if (pages[path] instanceof Error) throw pages[path];
      return pages[path];
    },
  };
  const run = (row, data) => instagramStep(row, 7, data, source);
  async function select() {
    const { choices } = await run(blank, { action: "instagramFind", revision: 1 });
    assert.ok(!JSON.stringify(choices).includes(token));
    const { id: accountId, proof, until } = choices[0];
    return { action: "instagramConnect", revision: 1, accountId, proof, until, confirm: true };
  }
  async function connect() {
    return (await run(blank, await select())).next;
  }
  return { run, connect, select, grant, calls, source, pages, account, post, msg, pageToken };
}
test("Instagram confirmation binds the exact account, admin and grant, with no credential in the preview", async () => {
  const f = fixture();
  const input = await f.select();
  await assert.rejects(f.run(blank, { ...input, accountId: "701" }), /changed/);
  await assert.rejects(instagramStep(blank, 8, input, f.source), /changed/);
  await assert.rejects(f.run(blank, { ...input, confirm: false }), /confirmation/);
  await assert.rejects(f.run(blank, { ...input, until: 1 }), /changed/);
  f.account.username = "renamed";
  await assert.rejects(f.run(blank, input), /changed/);
  f.account.username = "page_test";
  const saved = (await f.run(blank, input)).next;
  assert.ok(!saved.secret.includes(f.source.token));
  const before = f.calls.length;
  await assert.rejects(f.run(saved, input), /changed/);
  await assert.rejects(f.run(saved, { ...sync, accountId: "701" }), /changed/);
  await assert.rejects(f.run(saved, { ...sync, action: "instagramPublish" }), /Invalid/);
  await assert.rejects(f.run(saved, { ...sync, token: "client" }), /Invalid/);
  await assert.rejects(f.run({ ...saved, secret: randomBytes(64) }, sync), /changed/);
  assert.equal(f.calls.length, before);
});
test("Instagram deduplicates media and comments, ignores paging URLs and stops repeated cursors", async () => {
  const f = fixture();
  const saved = await f.connect();
  for (const edge of ["700/media", "800/comments"])
    f.pages[edge].paging = {
      next: "https://invalid.example/" + f.source.token,
      cursors: { after: "same" },
    };
  const media = (await f.run(saved, sync)).next;
  const full = (await f.run(media, comments)).next;
  assert.equal(full.snapshot.media.length, 1);
  assert.equal(full.snapshot.limited, true);
  assert.equal(full.snapshot.media[0].comments.length, 2);
  assert.match(full.snapshot.media[0].comments[1].text, /hidden/);
  assert.deepEqual(
    f.calls.filter(([p]) => p === "800/comments").map(([, a]) => a),
    [undefined, "same"],
  );
  for (const value of [
    f.source.token,
    f.pageToken,
    "PRIVATE_AUTHOR",
    "1234567890",
    "invalid.example",
    "cdninstagram",
  ])
    assert.ok(!JSON.stringify(full.snapshot).includes(value));
  const updated = (await f.run(full, { ...comments, revision: 4 })).next;
  assert.equal(updated.snapshot.media[0].comments.length, 2);
  const before = f.calls.length;
  await assert.rejects(f.run(updated, { ...comments, revision: 5, mediaId: "801" }), /changed/);
  const out = await f.run(updated, {
    action: "instagramDisconnect",
    revision: 5,
    ...target,
    confirm: true,
  });
  assert.deepEqual(out.next, { revision: 6, snapshot: null, secret: null });
  assert.equal(f.calls.length, before);
});
test("Instagram rejects expired or foreign credentials and revoked grants", async () => {
  for (const change of [
    { is_valid: false },
    { expires_at: 1 },
    { data_access_expires_at: 1 },
    { app_id: "666" },
    { scopes: [] },
  ]) {
    const f = fixture();
    Object.assign(f.grant, change);
    await assert.rejects(f.select(), /expired/);
    assert.equal(f.calls.length, 1);
  }
  const f = fixture(),
    row = await f.connect();
  f.grant.scopes.pop();
  await assert.rejects(f.run(row, sync), /changed/);
  const restricted = await f.connect();
  assert.equal(restricted.snapshot.allowed, false);
  const media = (await f.run(restricted, sync)).next;
  const before = f.calls.length;
  await assert.rejects(f.run(media, comments), /changed/);
  assert.equal(f.calls.length, before);
});
test("Instagram rejects cross-account media, mismatched threads and missing page credentials", async () => {
  const f = fixture(),
    row = await f.connect();
  f.post.owner.id = "701";
  await assert.rejects(f.run(row, sync), /incomplete/);
  f.post.owner.id = "700";
  f.post.media_type = "UNRECOGNIZED";
  f.post.permalink = "https://www.instagram.com.evil/p/x/";
  const media = (await f.run(row, sync)).next;
  assert.equal(media.snapshot.media[0].type, "UNSUPPORTED");
  assert.equal(media.snapshot.media[0].link, null);
  f.msg.media.id = "803";
  await assert.rejects(f.run(media, comments), /incomplete/);
  delete f.pages["me/accounts"].data[0].access_token;
  await assert.rejects(f.run(media, comments), /denied/);
  assert.equal(await thumbnail("https://s.cdninstagram.com.invalid/path", Date.now() + 100), null);
});
test("Instagram failures preserve the previous snapshot and never retry automatically", async () => {
  const f = fixture(),
    row = (await f.run(await f.connect(), sync)).next;
  const initial = JSON.stringify(row);
  for (const error of [
    graphError(401),
    graphError(403),
    graphError(429),
    graphError(400, 190),
    new Error("timeout"),
  ]) {
    const prior = f.calls.length;
    f.pages["800/comments"] = error;
    await assert.rejects(f.run(row, comments), error);
    assert.equal(f.calls.length, prior + 3);
    assert.equal(JSON.stringify(row), initial);
  }
});
test("hidden duplicates never resurface or copy across Instagram threads", async () => {
  const f = fixture();
  const saved = await f.connect();
  f.pages["700/media"].data.push({ ...f.post, id: "801" });
  f.pages["800/comments"].data.push({ ...f.msg, hidden: true });
  const media = (await f.run(saved, sync)).next;
  const full = (await f.run(media, comments)).next;
  assert.deepEqual(
    full.snapshot.media[0].comments.map((c) => c.id),
    ["901"],
  );
  f.pages["801/comments"] = { data: [{ ...f.msg, id: "901", media: { id: "801" } }] };
  await assert.rejects(f.run(full, { ...comments, mediaId: "801", revision: 4 }), /incomplete/);
});
