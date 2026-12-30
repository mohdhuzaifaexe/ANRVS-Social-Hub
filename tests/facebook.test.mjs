import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  facebookAction,
  facebookStatus,
  PageError,
  checkComment,
} from "../lib/facebook.ts";

const admin = { id: 5, role: "Admin" };
const token = "temporary-token-for-test";
const access = "page-token-for-test";
const input = {
  action: "facebookConnect",
  pageId: "92345678901234567",
  revision: 1,
  token,
};
const page = { id: input.pageId, name: "Samiti" };
function store() {
  const row = { revision: 1, page_id: null, secret: null };
  const events = [];
  return {
    row,
    events,
    async query(sql, values) {
      if (sql.startsWith("SELECT comment_threads"))
        return {
          rows:
            row.page_id === values[1]
              ? [{ thread: row.comment_threads?.[values[0]] }]
              : [],
        };
      if (sql.startsWith("SELECT *")) return { rows: [row] };
      if (sql.startsWith("SELECT page_id")) {
        assert.ok(!sql.includes("secret"));
        const { secret, ...visible } = row;
        return { rows: [visible] };
      }
      if (sql.startsWith("INSERT INTO events")) events.push(values[1]);
      else if (sql.startsWith("UPDATE")) {
        if (sql.includes("SET comment_threads=")) {
          row.comment_threads ??= {};
          row.comment_threads[values[0]] = JSON.parse(values[1]);
          return;
        }
        row.revision++;
        if (sql.includes("secret=$3"))
          Object.assign(row, {
            page_id: values[0],
            name: values[1],
            secret: values[2],
            status: "Verified",
          });
        else if (sql.includes("SET feed=$1"))
          Object.assign(row, {
            feed: JSON.parse(values[0]),
            comment_threads: JSON.parse(values[3]),
            sync_notice: values[1],
            status: "Verified",
            synced: row.revision,
          });
        else if (sql.includes("SET sync_notice=$1"))
          Object.assign(row, { sync_notice: values[0], status: values[1] });
        else if (sql.includes("secret=NULL"))
          Object.assign(row, {
            page_id: null,
            secret: null,
            status: "Disconnected",
            feed: [],
            comment_threads: {},
            synced: null,
          });
        else if (sql.includes("status=$1")) row.status = values[0];
        else row.status = "Verified";
      } else assert.fail(sql);
    },
  };
}
async function graph(path, fields, value, deadline, cursor) {
  if (path === "me") {
    assert.equal(value, access);
    return page;
  }
  assert.equal(value, token);
  if (!cursor)
    return {
      data: [],
      paging: {
        next: "https://example.invalid/never",
        cursors: { after: "abc" },
      },
    };
  assert.equal(cursor, "abc");
  return { data: [{ ...page, access_token: access }] };
}
test("admin access is checked before calling Meta", async () => {
  for (const role of ["Viewer", "Creator", "Reviewer"]) {
    for (const action of [
      "facebookFind",
      "facebookFindById",
      "facebookConnectById",
      "facebookConnect",
      "facebookCheck",
      "facebookSync",
      "facebookDisconnect",
    ])
      await assert.rejects(
        facebookAction(store(), { role }, { ...input, action }, () =>
          assert.fail(),
        ),
        (e) => e.status === 403,
      );
  }
});
test("Page selection, encryption, expiry, stale changes and disconnect", async () => {
  process.env.ANRVS_SOCIAL_KEY = randomBytes(32).toString("hex");
  const db = store();
  const find = await facebookAction(
    db,
    admin,
    { ...input, action: "facebookFind" },
    graph,
  );
  assert.deepEqual(find.pages, [page]);
  await assert.rejects(
    facebookAction(db, admin, { ...input, pageId: "991" }, graph),
    /no longer/,
  );
  await assert.rejects(
    facebookAction(db, admin, input, (...args) =>
      args[0] === "me" ? { ...page, id: "55" } : graph(...args),
    ),
    /mismatch/,
  );
  assert.equal(db.row.secret, null);
  await facebookAction(db, admin, input, graph);
  assert.ok(Buffer.isBuffer(db.row.secret));
  assert.equal(db.row.secret.includes(access), false);
  assert.equal((await facebookStatus(db)).secret, undefined);
  await assert.rejects(facebookAction(db, admin, input, graph), /changed/);
  const check = () => ({
    ...input,
    action: "facebookCheck",
    revision: db.row.revision,
  });
  await facebookAction(db, admin, check(), graph);
  assert.equal(db.row.status, "Verified");
  const saved = db.row.secret;
  await facebookAction(db, admin, check(), async () => {
    throw new PageError("Temporary", 502);
  });
  assert.equal(db.row.status, "Check failed");
  await facebookAction(db, admin, check(), async () => {
    throw new PageError("Expired", 400, true);
  });
  assert.equal(db.row.status, "Reconnect");
  assert.equal(db.row.secret, saved);
  await assert.rejects(
    facebookAction(
      db,
      admin,
      { ...input, revision: db.row.revision, pageId: "321" },
      graph,
    ),
    /Disconnect/,
  );
  process.env.ANRVS_SOCIAL_KEY = randomBytes(32).toString("hex");
  await facebookAction(db, admin, check(), () => assert.fail());
  assert.equal(db.row.status, "Reconnect");
  await facebookAction(
    db,
    admin,
    { ...check(), action: "facebookDisconnect" },
    () => assert.fail(),
  );
  assert.equal(db.row.secret, null);
  assert.doesNotMatch(JSON.stringify(db.events), /token-for-test/);
});

const preview = { ...input, action: "facebookFindById" };
const confirm = { ...input, action: "facebookConnectById" };
function directGraph(path, fields, bearer) {
  if (path === "me") {
    assert.equal(fields, "id,name");
    assert.equal(bearer, access);
    return page;
  }
  assert.equal(path, page.id);
  assert.equal(fields, "id,name,access_token");
  assert.equal(bearer, token);
  return { ...page, access_token: access };
}

test("direct Page lookup skips the list, verifies twice and stores only the confirmed Page credential", async () => {
  process.env.ANRVS_SOCIAL_KEY = randomBytes(32).toString("hex");
  const db = store();
  const calls = [];
  const read = (...args) => {
    calls.push(args[0]);
    return directGraph(...args);
  };
  const result = await facebookAction(db, admin, preview, read);
  assert.deepEqual(result, { pages: [page] });
  assert.equal(db.row.secret, null);
  assert.deepEqual(db.events, []);
  const saved = await facebookAction(db, admin, confirm, read);
  assert.deepEqual(calls, [page.id, "me", page.id, "me"]);
  assert.equal(db.row.page_id, page.id);
  assert.ok(Buffer.isBuffer(db.row.secret));
  assert.equal(db.row.secret.includes(access), false);
  await facebookAction(
    db,
    admin,
    { ...input, action: "facebookCheck", revision: 2 },
    read,
  );
  assert.equal(db.row.status, "Verified");
  assert.doesNotMatch(
    JSON.stringify([saved, db.events, await facebookStatus(db)]),
    /token-for-test/,
  );
  await assert.rejects(
    facebookAction(db, admin, confirm, () => assert.fail()),
    /changed/,
  );
  await assert.rejects(
    facebookAction(db, admin, { ...confirm, revision: 3, pageId: "123" }, () =>
      assert.fail(),
    ),
    /Disconnect/,
  );
  await facebookAction(db, admin, { ...confirm, revision: 3 }, read);
  assert.equal(db.row.revision, 4);
});

test("direct preview and confirmation reject malformed IDs before contacting Meta", async () => {
  process.env.ANRVS_SOCIAL_KEY = randomBytes(32).toString("hex");
  for (const request of [preview, confirm]) {
    for (const pageId of [
      "",
      "me",
      "123/other",
      "23?fields=name",
      "1".repeat(33),
      123,
    ]) {
      await assert.rejects(
        facebookAction(store(), admin, { ...request, pageId }, () =>
          assert.fail(),
        ),
        (e) => e.name === "ZodError",
      );
    }
  }
});

test("direct lookup fails closed on a missing grant, wrong Page, token reuse or lost access", async () => {
  process.env.ANRVS_SOCIAL_KEY = randomBytes(32).toString("hex");
  const db = store();
  for (const request of [preview, confirm]) {
    for (const [read, status] of [
      [() => page, 403],
      [() => ({ ...page, access_token: token }), 403],
      [() => ({ ...page, id: "123", access_token: access }), 409],
      [() => ({ ...page, access_token: "" }), 403],
      [
        (...args) =>
          args[0] === "me" ? { ...page, id: "123" } : directGraph(...args),
        409,
      ],
    ]) {
      await assert.rejects(
        facebookAction(db, admin, request, read),
        (e) => e.status === status,
      );
    }
  }
  await facebookAction(db, admin, preview, directGraph);
  await assert.rejects(
    facebookAction(db, admin, confirm, () => {
      throw new PageError("Expired", 400);
    }),
    /Expired/,
  );
  assert.equal(db.row.secret, null);
  assert.equal(db.row.revision, 1);
  assert.deepEqual(db.events, []);
});

const original = {
  id: page.id + "_987",
  message: "टांडा से अकबरपुर",
  created_time: "2026-12-29T21:00:00+0000",
  permalink_url: "https://www.facebook.com/samiti/posts/987",
  full_picture: "https://scontent.example.fbcdn.net/post.jpg?sig=abc",
  shares: { count: 0 },
  reactions: { summary: { total_count: 7 } },
  comments: {
    data: [{ message: "private comment" }],
    summary: { total_count: 3 },
  },
};
async function connected() {
  process.env.ANRVS_SOCIAL_KEY = randomBytes(32).toString("hex");
  const db = store();
  await facebookAction(db, admin, confirm, directGraph);
  return db;
}
function sync(db, getPosts, revision = db.row.revision) {
  return facebookAction(
    db,
    admin,
    {
      action: "facebookSync",
      pageId: page.id,
      revision,
      token: "ignored-client-token",
      after: "ignore",
    },
    (path, fields, bearer, deadline, cursor) => {
      if (path === "me") return directGraph(path, fields, bearer);
      assert.equal(path, page.id + "/published_posts");
      assert.equal(bearer, access);
      assert.equal(cursor, undefined);
      return getPosts(fields);
    },
  );
}
test("Facebook feed is read only, ordered, deduplicated and limited to public post fields", async () => {
  const db = await connected();
  const older = {
    id: "102",
    created_time: 1700000000,
    full_picture: "https://fbcdn.net.attacker.invalid/x",
    permalink_url: "https://www.facebook.com/a?access_token=private",
  };
  const result = await sync(db, (fields) => {
    assert.match(fields, /comments\.limit\(0\)/);
    return {
      data: [older, original, original],
      paging: { next: "private cursor" },
    };
  });
  assert.equal(db.row.feed.length, 2);
  const [first, second] = db.row.feed;
  assert.equal(first.published, "2026-12-29T21:00:00.000Z");
  assert.equal(first.photo, original.full_picture);
  assert.equal(first.link, original.permalink_url);
  assert.deepEqual([first.reactions, first.comments, first.shares], [7, 3, 0]);
  assert.deepEqual(
    [second.photo, second.comments, second.text],
    [null, null, ""],
  );
  assert.equal(
    second.link,
    "https://www.facebook.com/" + page.id + "/posts/102",
  );
  assert.doesNotMatch(
    JSON.stringify([db.row.feed, db.events, result]),
    /token-for-test|private|attacker/,
  );
  await assert.rejects(
    sync(db, () => assert.fail(), 2),
    /changed/,
  );
  await sync(db, () => ({ data: [{ ...original, message: "Updated" }] }));
  assert.equal(db.row.feed.length, 1);
  assert.equal(db.row.feed[0].text, "Updated");
  await sync(db, () => ({ data: [] }));
  assert.deepEqual(db.row.feed, []);
});
test("Facebook feed retries fewer fields when summaries are denied", async () => {
  const db = await connected();
  let calls = 0;
  await sync(db, (fields) => {
    calls++;
    if (fields.includes("reactions")) throw new PageError("Denied", 403, true);
    return { data: [{ id: "15", created_time: "1760000000" }] };
  });
  assert.equal(calls, 5);
  assert.equal(db.row.feed[0].reactions, null);
  assert.equal(db.row.sync_notice, null);
  assert.equal(db.row.status, "Verified");
});
test("Invalid responses and lost access keep the last successful feed until disconnect", async () => {
  const db = await connected();
  await sync(db, () => ({ data: [original] }));
  const { feed, synced } = db.row;
  for (const invalid of [
    {},
    { data: [{ ...original, id: "3_41" }] },
    { data: [{ ...original, created_time: "invalid" }] },
    { data: [{ ...original, message: access }] },
    { data: Array(26).fill(original) },
  ]) {
    await sync(db, () => invalid);
    assert.equal(db.row.feed, feed);
    assert.equal(db.row.synced, synced);
    assert.match(db.row.sync_notice, /failed/);
  }
  await sync(db, () => {
    throw new PageError("denied", 403, true);
  });
  assert.match(db.row.sync_notice, /pages_read_engagement/);
  assert.equal(db.row.status, "Verified");
  let calls = 0;
  await sync(db, () => {
    calls++;
    throw new PageError("expired", 400, true);
  });
  assert.equal(calls, 1);
  assert.equal(db.row.status, "Reconnect");
  assert.equal(db.row.feed, feed);
  assert.equal(db.row.synced, synced);
  await facebookAction(
    db,
    admin,
    {
      action: "facebookDisconnect",
      pageId: page.id,
      revision: db.row.revision,
    },
    () => assert.fail(),
  );
  assert.equal(db.row.synced, null);
  assert.deepEqual(db.row.feed, []);
});

test("a rejected metric does not discard other counts or mix up posts", async () => {
  for (const blocked of ["comments", "reactions", "shares"]) {
    const db = await connected();
    const calls = [];
    await sync(db, (fields) => {
      calls.push(fields);
      if (fields.includes(blocked)) throw new PageError("No access", 403, true);
      if (fields.includes("message"))
        return {
          data: [
            { id: "21", created_time: 1700000001, message: "नया" },
            { id: "22", created_time: 1700000000, message: "पुराना" },
          ],
        };
      return {
        data: [
          {
            id: "22",
            shares: { count: 9 },
            reactions: { summary: { total_count: 18 } },
            comments: { summary: { total_count: 30 } },
          },
          { id: "23", shares: { count: 19 } },
          { ...original, id: "21", message: "ignore this" },
        ],
      };
    });
    assert.equal(calls.length, 5);
    assert.equal(db.row.sync_notice, null);
    assert.equal(db.row.feed.length, 2);
    const [a, b] = db.row.feed;
    assert.equal(a.text, "नया");
    assert.equal(a[blocked], null);
    assert.equal(b[blocked], null);
    for (const [field, expected] of Object.entries({
      comments: [3, 30],
      reactions: [7, 18],
      shares: [0, 9],
    })) {
      if (field !== blocked) assert.deepEqual([a[field], b[field]], expected);
    }
    assert.doesNotMatch(
      JSON.stringify(db.row.feed),
      /private comment|ignore this/,
    );
  }
});

test("optional failures leave missing values unknown and expired tokens preserve the prior snapshot", async () => {
  const db = await connected();
  const fieldsFor = (fields) => {
    if (fields.includes("message") && fields.includes("comments"))
      throw new PageError("Denied", 403, true);
    if (fields.includes("message"))
      return { data: [{ id: "11", created_time: 1700000100 }] };
    if (fields.includes("comments")) throw new PageError("Timeout", 502);
    if (fields.includes("reactions"))
      return {
        data: [{ id: "11", reactions: { summary: { total_count: -5 } } }],
      };
    return { data: [{ id: "11", shares: { count: 6 } }] };
  };
  await sync(db, fieldsFor);
  const { synced, feed } = db.row;
  assert.equal(feed[0].comments, null);
  assert.equal(feed[0].reactions, null);
  assert.equal(feed[0].shares, 6);
  await sync(db, (fields) => {
    if (fields === "id,shares") throw new PageError("Expired", 400, true);
    return fieldsFor(fields);
  });
  assert.equal(db.row.status, "Reconnect");
  assert.equal(db.row.feed, feed);
  assert.equal(db.row.synced, synced);
});
test("legacy count notice is informational and genuine failures stay visible", async () => {
  const db = await connected();
  db.row.sync_notice = "Some engagement counts are unavailable from Facebook.";
  assert.equal((await facebookStatus(db)).sync_notice, null);
  db.row.sync_notice = "Sync failed. Check your connection and retry.";
  assert.equal((await facebookStatus(db)).sync_notice, db.row.sync_notice);
});

async function commentStore() {
  const db = await connected();
  await sync(db, () => ({ data: [original] }));
  return db;
}
function importThread(db, response, overrides = {}) {
  return facebookAction(
    db,
    admin,
    {
      action: "facebookComments",
      pageId: page.id,
      revision: db.row.revision,
      postId: original.id,
      ...overrides,
    },
    (path, fields, bearer) => {
      if (path === "me") return directGraph(path, fields, bearer);
      assert.equal(path, original.id + "/comments");
      assert.equal(fields, "id,message,created_time");
      assert.equal(bearer, access);
      return response();
    },
  );
}
const message = {
  id: "987_1",
  message: "ट्रेन कब चलेगी?",
  created_time: 1700000000,
};
test("comments use the saved Page credential, omit authors, suppress contact details and stay separate from counts", async () => {
  const db = await commentStore();
  const feed = structuredClone(db.row.feed);
  const response = await importThread(db, () => ({
    data: [
      { ...message, from: { name: "Example private profile" } },
      message,
      {
        ...message,
        id: "987_2",
        message: "फोन ९८७६५ ४३२१०",
        created_time: 1700000001,
      },
      { ...message, id: "3", message: "someone@example.org" },
      { ...message, id: "4", message: "PNR details" },
      { ...message, id: "5", message: "A".repeat(2998) + "🚆🚆" },
      { ...message, id: "6", message: null },
    ],
    paging: { next: "unused-cursor" },
  }));
  assert.deepEqual(response, { commentsSynced: true });
  const { comments } = db.row.comment_threads[original.id];
  assert.equal(comments.length, 6);
  assert.equal(comments[0].id, "987_2");
  assert.equal(comments.filter((c) => c.hidden).length, 3);
  assert.ok(comments.find((c) => c.id === "5").truncated);
  assert.equal(comments.find((c) => c.id === "6").text, "");
  assert.doesNotMatch(
    JSON.stringify(db.row.comment_threads),
    /९८७६|someone|private profile|unused-cursor|PNR details|\uD83D(?![\uDC00-\uDFFF])/u,
  );
  assert.deepEqual(db.row.feed, feed);
  assert.ok(!JSON.stringify(db.events).includes(message.message));
  const key = [page.id, original.id, message.id].join(":");
  await checkComment(db, key, message.message);
  await assert.rejects(checkComment(db, key, "forged"), { status: 409 });
  await assert.rejects(
    checkComment(db, "1:" + original.id + ":" + message.id, message.message),
    { status: 409 },
  );
  await importThread(db, () => ({ data: [] }));
  assert.deepEqual(db.row.comment_threads[original.id].comments, []);
  await assert.rejects(checkComment(db, key, message.message), { status: 409 });
});
test("invalid, foreign and stale comment targets are blocked before any provider call", async () => {
  const db = await commentStore();
  let calls = 0;
  for (const change of [
    { postId: "../me" },
    { postId: "99_42" },
    { revision: 0 },
    { pageId: "5" },
  ]) {
    await assert.rejects(
      facebookAction(
        db,
        admin,
        {
          action: "facebookComments",
          postId: original.id,
          pageId: page.id,
          revision: db.row.revision,
          ...change,
        },
        () => {
          calls++;
        },
      ),
    );
  }
  assert.equal(calls, 0);
});
test("comment failures keep the last good snapshot, feed rotation and disconnect clear it", async () => {
  const db = await commentStore();
  const load = () => ({ data: [message] });
  await importThread(db, load);
  const prior = structuredClone(db.row.comment_threads);
  await assert.rejects(
    importThread(db, () => {
      throw new PageError("provider", 403, true);
    }),
    /pages_read_user_content/,
  );
  for (const bad of [
    { id: "test" },
    { created_time: "not a date" },
    { message: access },
  ]) {
    await assert.rejects(
      importThread(db, () => ({ data: [{ ...message, ...bad }] })),
      PageError,
    );
  }
  await assert.rejects(
    importThread(db, () => ({ data: Array(51).fill(message) })),
    PageError,
  );
  assert.deepEqual(db.row.comment_threads, prior);
  await sync(db, () => ({ data: [original] }));
  assert.deepEqual(db.row.comment_threads, prior);
  await sync(db, () => ({ data: [] }));
  assert.deepEqual(db.row.comment_threads, {});
  await sync(db, () => ({ data: [original] }));
  await importThread(db, load);
  await facebookAction(db, admin, {
    action: "facebookDisconnect",
    pageId: page.id,
    revision: db.row.revision,
  });
  assert.deepEqual(db.row.comment_threads, {});
});

async function probe(db, response, change = {}) {
  return facebookAction(
    db,
    admin,
    {
      action: "facebookCheckReply",
      pageId: page.id,
      revision: db.row.revision,
      postId: original.id,
      commentId: message.id,
      synced: db.row.comment_threads[original.id].synced,
      ...change,
    },
    (path, fields, bearer) => {
      if (path === "me") return directGraph(path, fields, bearer);
      assert.equal(path, message.id + "/comments");
      assert.equal(fields, "from{id},is_private");
      assert.equal(bearer, access);
      return response();
    },
  );
}
test("only a matching Page ID signals a reply and provider details never reach the cache", async () => {
  const db = await commentStore();
  const load = () => ({ data: [message, { ...message, id: "987_2" }] });
  await importThread(db, load);
  const thread = () => db.row.comment_threads[original.id];
  const prior = structuredClone(thread());
  const response = await probe(db, () => ({
    data: [
      { from: { id: "8", name: "unrelated user" } },
      {
        from: { id: page.id, name: "another name" },
        message: "private body",
        id: "987_200",
      },
    ],
    paging: { next: "sensitive URL" },
  }));
  assert.deepEqual(response, { replyChecked: true });
  const status = thread().comments[0].replyCheck;
  assert.equal(status.found, true);
  assert.ok(Date.parse(status.checked) > 0);
  prior.comments[0].replyCheck = status;
  assert.deepEqual(thread(), prior);
  assert.doesNotMatch(
    JSON.stringify([thread(), db.events]),
    /987_200|private body|sensitive URL|another name|unrelated user/,
  );
  await importThread(db, load);
  assert.deepEqual(thread().comments[0].replyCheck, status);
  await importThread(db, () => ({ data: [{ ...message, message: "edited" }] }));
  assert.equal(thread().comments[0].replyCheck, undefined);
});
test("missing actors, private replies and equal display names do not confirm a match", async () => {
  const db = await commentStore();
  await importThread(db, () => ({ data: [message] }));
  await probe(db, () => ({
    data: [
      { from: null },
      {},
      { from: { name: page.name, id: "321" } },
      { from: { id: page.id }, is_private: true },
    ],
  }));
  assert.equal(
    db.row.comment_threads[original.id].comments[0].replyCheck.found,
    false,
  );
});
test("stale reply checks stop locally and a failed read preserves the previous check", async () => {
  const db = await commentStore();
  await importThread(db, () => ({ data: [message] }));
  let calls = 0;
  for (const mutation of [
    { commentId: "123_1" },
    { commentId: "../me" },
    { synced: "old" },
    { postId: "123" },
    { revision: 0 },
  ]) {
    await assert.rejects(
      facebookAction(
        db,
        admin,
        {
          action: "facebookCheckReply",
          pageId: page.id,
          postId: original.id,
          commentId: message.id,
          revision: db.row.revision,
          synced: db.row.comment_threads[original.id].synced,
          ...mutation,
        },
        () => {
          calls++;
        },
      ),
    );
  }
  assert.equal(calls, 0);
  await probe(db, () => ({ data: [{ from: { id: page.id } }] }));
  const snapshot = structuredClone(db.row.comment_threads);
  await assert.rejects(
    probe(db, () => {
      throw new PageError("provider detail", 403, true);
    }),
    /Could not verify this reply/,
  );
  await assert.rejects(
    probe(db, () => ({ data: Array(51).fill({}) })),
    { status: 502 },
  );
  assert.deepEqual(db.row.comment_threads, snapshot);
});
