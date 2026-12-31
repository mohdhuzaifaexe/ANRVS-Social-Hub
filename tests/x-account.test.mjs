import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { xStep, xFailure, XError, xAccount } from "../lib/x-account.ts";
import { estimateX, xPostLink } from "../lib/desk.ts";

const start = { revision: 1, pending: null, secret: null, snapshot: null };
const admin = { role: "Admin", id: 3 };
const preview = { action: "xPreview", revision: 1, acceptCost: true };
const connect = {
  action: "xConnect",
  revision: 2,
  accountId: "27",
  confirm: true,
  acceptCost: true,
};
const sync = { action: "xSync", revision: 3, accountId: "27", acceptCost: true };
const disconnect = { action: "xDisconnect", revision: 4, accountId: "27", confirm: true };
function fixture() {
  const calls = [];
  const grant = {
    scope: "users.read tweet.read",
    expires: Date.now() + 600000,
    token: randomBytes(32).toString("hex"),
  };
  const profile = { data: { id: "27", username: "railtest", protected: false } };
  const post = {
    id: "1900000000000000001",
    author_id: "27",
    created_at: "2026-12-12T14:00:00Z",
    text: "ट्रेन 🚆",
    extra: grant.token,
  };
  const data = { data: [post], meta: { next_token: "repeat", result_count: 1 } };
  const adapter = {
    key: randomBytes(32),
    grant,
    async read(token, deadline, account, cursor) {
      assert.equal(token, grant.token);
      assert.ok(deadline > Date.now());
      calls.push({ account, cursor });
      if (!account) return profile;
      assert.equal(account, "27");
      if (data.fail) throw data.fail;
      return data;
    },
  };
  const run = (row, cmd, me = admin) => xStep(row, me, cmd, adapter, "live");
  const linked = async () => run(await run(start, preview), connect);
  return { run, linked, profile, data, post, calls, grant, adapter };
}

test("X handles NFC, Hindi, emoji, link punctuation and advisory over-length captions", () => {
  assert.equal(estimateX("टांडा 🚆 https://example.org/test"), 32);
  assert.equal(estimateX("👩🏽‍🚀🇮🇳👨‍👩‍👧‍👦"), 6);
  assert.equal(estimateX("https://example.org/rail।"), 24);
  assert.equal(estimateX("e\u0301".repeat(281)), 281);
});
test("X post links keep large IDs and strip tracking without fetching", () => {
  const id = "1940000000000000001",
    expected = { id, url: "https://x.com/rail/status/" + id };
  for (const host of ["mobile.twitter.com", "www.x.com", "x.com"])
    assert.deepEqual(
      xPostLink("https://" + host + "/rail/status/" + id + "/photo/1?s=20#x"),
      expected,
    );
  assert.equal(xPostLink("https://x.com/i/web/status/98").id, "98");
  for (const link of [
    "http://x.com/a/status/2",
    "https://x.com/a",
    "https://x.com.evil/a/status/2",
    "https://x.com/a/status/0",
    "https://guest@x.com/a/status/1",
    "https://x.com/a/status/1/fake",
  ])
    assert.equal(xPostLink(link), null);
});
test("X rejects readers, missing cost approval, writes, forged tokens and expired or broad scopes before any read", async () => {
  const f = fixture();
  await assert.rejects(f.run(start, preview, { role: "Reviewer", id: 4 }));
  for (const command of [
    { ...preview, acceptCost: false },
    { ...preview, action: "xPublish" },
    { ...preview, token: "client" },
  ])
    await assert.rejects(f.run(start, command));
  for (const scope of ["tweet.read", "users.read tweet.read tweet.write", "users.read"]) {
    f.grant.scope = scope;
    await assert.rejects(f.run(start, preview));
  }
  f.grant.scope = "users.read tweet.read";
  f.grant.expires = 1;
  await assert.rejects(f.run(start, preview));
  assert.equal(f.calls.length, 0);
});
test("X confirms the same admin and account twice, rejects double actions and expires the selection", async () => {
  const f = fixture(),
    choice = await f.run(start, preview);
  assert.equal(choice.secret, null);
  assert.ok(!JSON.stringify(choice).includes(f.grant.token));
  await assert.rejects(f.run(choice, { ...connect, confirm: false }));
  await assert.rejects(f.run(choice, connect, { ...admin, id: 4 }));
  await assert.rejects(f.run(choice, { ...connect, accountId: "28" }));
  await assert.rejects(f.run({ ...choice, pending: { ...choice.pending, until: 1 } }, connect));
  assert.equal(f.calls.length, 1);
  f.profile.data.id = "28";
  await assert.rejects(f.run(choice, connect));
  f.profile.data.id = "27";
  f.profile.data.protected = true;
  await assert.rejects(f.run(choice, connect));
  f.profile.data.protected = false;
  const row = await f.run(choice, connect);
  assert.ok(!row.secret.includes(f.grant.token));
  const count = f.calls.length;
  await assert.rejects(f.run(row, connect));
  await assert.rejects(f.run(row, { ...sync, accountId: "28" }));
  await assert.rejects(f.run({ ...row, secret: randomBytes(72) }, sync));
  assert.equal(f.calls.length, count);
});
test("X sync deduplicates IDs, stops repeated cursors, masks PNR and clears just its own connection", async () => {
  const f = fixture(),
    saved = await f.linked();
  f.data.data.push({ ...f.post, id: "2", text: "PNR 1234567890" });
  f.data.meta.result_count = 2;
  const result = await f.run(saved, sync);
  assert.equal(result.snapshot.posts.length, 2);
  assert.equal(result.snapshot.limited, true);
  assert.equal(result.snapshot.posts[0].id, f.post.id);
  assert.deepEqual(
    f.calls.filter((c) => c.account).map((c) => c.cursor),
    [undefined, "repeat"],
  );
  assert.ok(!JSON.stringify(result.snapshot).includes("1234567890"));
  assert.ok(!JSON.stringify(result.snapshot).includes(f.grant.token));
  const count = f.calls.length;
  await assert.rejects(f.run(result, sync));
  assert.deepEqual(await xStep(result, admin, disconnect, null, "off"), { ...start, revision: 5 });
  assert.equal(f.calls.length, count);
});
test("X failures and partial pages keep the previous snapshot without retries", async () => {
  const f = fixture(),
    saved = await f.run(await f.linked(), sync),
    before = JSON.stringify(saved);
  const again = { ...sync, revision: 4 };
  for (const err of [401, 402, 403, 429, 500, 504]) {
    f.data.fail = err === 504 ? new XError("timeout", 504) : xFailure(err);
    const count = f.calls.length;
    await assert.rejects(f.run(saved, again), (e) => e.status === f.data.fail.status);
    assert.equal(f.calls.length, count + 2);
  }
  delete f.data.fail;
  f.post.author_id = "900";
  await assert.rejects(f.run(saved, again));
  f.post.author_id = "27";
  f.data.errors = [{ detail: "private error" }];
  await assert.rejects(f.run(saved, again));
  f.profile.data.username = "different";
  await assert.rejects(f.run(saved, again));
  assert.equal(JSON.stringify(saved), before);
});
test("sample X connection is private to a session and never queries platform tables", async (t) => {
  const old = process.env.ANRVS_PREVIEW;
  process.env.ANRVS_PREVIEW = "1";
  t.after(() => {
    if (old === undefined) delete process.env.ANRVS_PREVIEW;
    else process.env.ANRVS_PREVIEW = old;
  });
  const read = (session, input) =>
    xAccount(
      {
        query() {
          throw Error("unexpected SQL");
        },
      },
      admin,
      session,
      async () => admin,
      input && { ...input, mode: "sample" },
    );
  const choice = await read("first", preview);
  assert.equal(choice.pending.id, "3201");
  assert.equal((await read("second")).pending, null);
  const selected = { ...connect, accountId: "3201" };
  const outcomes = await Promise.allSettled([read("first", selected), read("first", selected)]);
  assert.equal(outcomes.filter((x) => x.status === "fulfilled").length, 1);
  const out = await read("first", { ...sync, accountId: "3201" });
  assert.equal(out.snapshot.posts.length, 2);
  assert.ok(!JSON.stringify(out).includes("offline-example-session"));
  assert.equal((await read("first", { ...disconnect, accountId: "3201" })).snapshot, null);
});
