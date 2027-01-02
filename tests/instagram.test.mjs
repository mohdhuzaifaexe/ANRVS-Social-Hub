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

test("older windows recheck ownership, keep matching checks, hide cursors and stop at 48", async () => {
  const f = fixture();
  const row = await f.connect();
  const read = f.source.read;
  const seen = [];
  f.source.read = async (path, fields, token, deadline, after) => {
    if (path !== "700/media") return read(path, fields, token, deadline, after);
    assert.match(fields, /like_count,comments_count/);
    const n = after ? Number(after.slice(1)) : 0;
    seen.push(n);
    return {
      data: Array.from({ length: 12 }, (_, i) => ({
        ...f.post,
        id: String(800 + 12 * n + i),
        like_count: i === 0 ? 0 : -1,
        comments_count: i === 1 ? 2 : null,
      })),
      paging: { next: "https://example.org/secret", cursors: { after: "c" + (n + 1) } },
    };
  };
  const media = (await f.run(row, sync)).next;
  assert.equal(media.snapshot.media.length, 12);
  assert.equal(media.snapshot.media[0].likes, 0);
  assert.equal(media.snapshot.media[1].likes, null);
  assert.equal(media.snapshot.media[1].reported, 2);
  const old = (await f.run(media, comments)).next;
  let current = {
    ...old,
    snapshot: { ...old.snapshot, windowSize: undefined, moreMedia: undefined },
  };
  const extend = () =>
    f.run(current, { ...target, revision: current.revision, action: "instagramOlder" });
  for (const size of [24, 36, 48]) {
    seen.length = 0;
    current = (await extend()).next;
    assert.equal(current.snapshot.media.length, size);
    assert.equal(current.snapshot.media[0].comments.length, 2);
    assert.equal(seen.length, size / 12 + 1);
    assert.ok(!JSON.stringify(current.snapshot).includes("example.org"));
  }
  const before = f.calls.length;
  await assert.rejects(extend(), /changed/);
  assert.equal(before, f.calls.length);
  const refreshed = (await f.run(current, { ...sync, revision: current.revision })).next;
  assert.equal(refreshed.snapshot.media.length, 48);
});

test("Instagram bulk sync checks every target before reading and commits all or none", async () => {
  const f = fixture();
  f.pages["700/media"].data.push({ ...f.post, id: "801" }, { ...f.post, id: "802" });
  const media = (await f.run(await f.connect(), sync)).next;
  const batch = {
    action: "instagramBatch",
    ...target,
    revision: 3,
    mediaIds: ["800", "801", "802"],
  };
  const before = f.calls.length;
  for (const mediaIds of [[], ["800", "800"], ["801", "777"], ["800", "801", "802", "803", "804"]])
    await assert.rejects(f.run(media, { ...batch, mediaIds }));
  await assert.rejects(f.run(media, { ...batch, revision: 2 }));
  await assert.rejects(f.run(media, { ...batch, token: "bad" }));
  assert.equal(f.calls.length, before);
  const original = JSON.stringify(media);
  f.pages["801/comments"] = graphError(429);
  f.pages["802/comments"] = { data: [] };
  await assert.rejects(f.run(media, batch), /rate limit/);
  assert.equal(f.calls.at(-1)[0], "801/comments");
  assert.equal(JSON.stringify(media), original);
  f.pages["801/comments"] = { data: [{ ...f.msg, media: { id: "801" } }] };
  await assert.rejects(f.run(media, batch), /incomplete/);
  f.pages["801/comments"].data[0].id = "950";
  const full = (await f.run(media, batch)).next;
  assert.equal(full.revision, 4);
  assert.deepEqual(
    full.snapshot.media.map((p) => p.comments.length),
    [2, 1, 0],
  );
  assert.ok(full.snapshot.media.every((p) => !!p.checked));
  assert.equal(JSON.stringify(media), original);
  f.grant.scopes.pop();
  await assert.rejects(f.run(full, { ...batch, revision: 4 }), /changed/);
});

async function renewalFixture() {
  const old = fixture();
  const synced = (await old.run(await old.connect(), sync)).next;
  const row = (await old.run(synced, comments)).next;
  Object.assign(row.snapshot, { expires: 1, windowSize: 36, moreMedia: true });
  const fresh = fixture();
  fresh.source.key = old.source.key;
  const preview = { action: "instagramPreviewRenewal", ...target, revision: row.revision };
  return { old, row, fresh, preview };
}

test("expired Instagram renewal retains media and comments and uses the replacement after removing the temporary token", async () => {
  const { old, row, fresh, preview } = await renewalFixture();
  const before = structuredClone(row.snapshot);
  await assert.rejects(old.run(row, preview), /already saved/);
  const result = await fresh.run(row, preview);
  assert.equal(result.next, undefined);
  assert.equal(result.choices.length, 1);
  assert.ok(!JSON.stringify(result).includes(fresh.source.token));
  const { proof, until, expires } = result.choices[0];
  const confirm = { ...preview, action: "instagramRenew", confirm: true, proof, until };
  await assert.rejects(instagramStep(row, 9, confirm, fresh.source), /changed/);
  await assert.rejects(fresh.run(row, { ...confirm, until: 1 }), /changed/);
  await assert.rejects(fresh.run(row, { ...confirm, confirm: false }), /confirmation/);
  await assert.rejects(fresh.run(row, { ...confirm, token: "client" }), /Invalid/);
  const next = (await fresh.run(row, confirm)).next;
  assert.deepEqual(row.snapshot, before);
  assert.deepEqual(next.snapshot, { ...before, expires });
  assert.equal(next.revision, row.revision + 1);
  assert.notDeepEqual(next.secret, row.secret);
  assert.ok(!next.secret.includes(fresh.source.token));
  await assert.rejects(fresh.run(next, confirm), /changed/);
  fresh.source.token = undefined;
  await fresh.run(next, { ...comments, revision: next.revision });
});

test("Instagram renewal rejects a different app, account, Page, missing grant or changed access", async () => {
  const { row, fresh, preview } = await renewalFixture();
  const before = JSON.stringify(row);
  const { proof, until } = (await fresh.run(row, preview)).choices[0];
  const confirm = { ...preview, action: "instagramRenew", confirm: true, proof, until };
  const other = fixture();
  other.source.key = fresh.source.key;
  other.grant.expires_at = fresh.grant.expires_at;
  await assert.rejects(other.run(row, confirm), /changed/);
  for (const [object, field, replacement] of [
    [fresh.account, "id", "701"],
    [fresh.account, "username", "other"],
    [fresh.pages["me/accounts"].data[0], "id", "501"],
    [fresh.grant, "app_id", "102"],
    [fresh.grant, "user_id", "202"],
    [fresh.grant, "scopes", fresh.grant.scopes.slice(0, -1)],
    [fresh.grant, "expires_at", 1],
    [fresh.source, "token", undefined],
  ]) {
    const prior = object[field];
    object[field] = replacement;
    await assert.rejects(fresh.run(row, confirm));
    object[field] = prior;
  }
  assert.equal(JSON.stringify(row), before);
});
