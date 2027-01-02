import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import {
  facebookAction,
  manageInbox,
  sendFacebookReply,
  publishFacebookPost,
  postPageReply,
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
  const row = { revision: 1, page_id: null, secret: null, profile_version: 0, profile_match:null };
  const events = [];
  return {
    row,
    events,
    async query(sql, values) {
      if (sql.startsWith("SELECT DISTINCT ON (comment_id)")) return { rows: [] };
      if (sql.startsWith("INSERT INTO facebook_moderation")) {
        (row.decisions ??= []).push(values);
        return { rowCount: 1, rows: [{ happened: new Date() }] };
      }
      if (sql.startsWith("UPDATE items SET comment_blocked")) return { rowCount: 0 };
      if (sql.startsWith("DELETE FROM facebook_author_reviews") ||
          sql.startsWith("UPDATE facebook_author_reviews")) return { rows: [] };
      if (sql.startsWith("SELECT comment_threads"))
        return {
          rows:
            row.page_id === values[1]
              ? [{ thread: row.comment_threads?.[values[0]] }]
              : [],
        };
      if (sql.startsWith("SELECT topic FROM station_log"))
        return { rows: values[0] === "line" ? [{topic:"line"}] : [] };
      if (sql.startsWith("SELECT station FROM stations"))
        return { rows: values[0].filter(key => ["Tanda", "Katehari"].includes(key)).map(station=>({station})) };
      if (sql.startsWith("SELECT *")) return { rows: [row] };
      if (sql.startsWith("SELECT page_id")) {
        assert.ok(!sql.includes("secret"));
        const { secret, analytics, profile_match, profile_version, ...visible } = row;
        return { rows: [visible] };
      }
      if (sql.startsWith("INSERT INTO events")) events.push(values[1]);
      else if (sql.startsWith("UPDATE")) {
        if (sql.includes("SET comment_threads=")) {
          row.comment_threads ??= {};
          row.comment_threads[values[0]] = JSON.parse(values[1]);
          return;
        }
        if (sql.includes("SET profile_match=")) {
          row.profile_match = values[0];
          row.profile_version++;
          return;
        }
        row.revision++;
        if (sql.includes("secret=$3"))
          Object.assign(row, {
            page_id: values[0],
            name: values[1],
            secret: values[2],
            post_grant: values[3],
            insights_grant: values[4],
            status: "Verified",
          });
        else if (sql.includes("SET analytics=$1"))
          row.analytics = JSON.parse(values[0]);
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
            analytics: null,
            insights_grant: null,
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
      "facebookAnalytics",
      "facebookClassify",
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
  if (path === "me/permissions") {
    assert.equal(bearer, token);
    assert.equal(fields, "permission,status");
    return { data: [
      { permission: "pages_manage_posts", status: "granted" },
      { permission: "read_insights", status: "granted" },
    ] };
  }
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
  assert.deepEqual(calls, [page.id, "me", page.id, "me", "me/permissions"]);
  assert.equal(db.row.post_grant, true);
  assert.equal(db.row.insights_grant, true);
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
      assert.ok(["id,message,created_time,from{id}", "id,message,created_time"].includes(fields));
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

test("batch reads preserve prior results for failures and reject unrelated IDs", async () => {
  const db = await commentStore();
  await importThread(db, () => ({
    data: [message, { ...message, id: "987_2" }],
  }));
  const thread = () => db.row.comment_threads[original.id];
  thread().comments[1].replyCheck = { found: true, checked: "yesterday" };
  const request = {
    action: "facebookCheckBatch",
    revision: db.row.revision,
    pageId: page.id,
    postId: original.id,
    synced: thread().synced,
    commentIds: [message.id, "987_2"],
  };
  const reader = (path, fields, bearer) => {
    if (path === "me") return directGraph(path, fields, bearer);
    if (path === "987_2/comments") throw new Error("offline");
    return { data: [{ from: { id: page.id } }] };
  };
  const result = await facebookAction(db, admin, request, reader);
  assert.equal(result.checked, 1);
  assert.ok(thread().comments[0].replyCheck.found);
  assert.equal(thread().comments[1].replyCheck.checked, "yesterday");
  for (const commentIds of [
    [],
    ["987_3"],
    ["987_2", "987_2"],
    Array(5).fill(message.id),
  ])
    await assert.rejects(
      facebookAction(db, admin, { ...request, commentIds }, () =>
        assert.fail(),
      ),
    );
});

test("reply preview only returns public Page text, hides contacts and stores nothing", async () => {
  const db = await commentStore();
  await importThread(db, () => ({ data: [message] }));
  const before = structuredClone(db.row.comment_threads);
  const result = await facebookAction(
    db,
    admin,
    {
      action: "facebookReadReplies",
      revision: db.row.revision,
      pageId: page.id,
      postId: original.id,
      synced: before[original.id].synced,
      commentId: message.id,
    },
    (path, fields, bearer) => {
      if (path === "me") return directGraph(path, fields, bearer);
      assert.equal(path, message.id + "/comments");
      assert.equal(fields, "from{id},is_private,message");
      return {
        data: [
          { from: page, message: "धन्यवाद", is_private: false },
          { from: page, message: "private", is_private: true },
          { from: page, message: "unknown" },
          { from: { id: "7" }, message: "visitor", is_private: false },
          { message: "anonymous", is_private: false },
          { from: page, message: "9876543210", is_private: false },
          { from: page, message: access, is_private: false },
        ],
      };
    },
  );
  assert.deepEqual(result.messages, [
    "धन्यवाद",
    "[Possible private details hidden]",
    "[Possible private details hidden]",
  ]);
  assert.deepEqual(db.row.comment_threads, before);
});

test("one Graph POST uses a fixed URL, private headers and only the approved text", async () => {
  let calls = 0;
  const result = await postPageReply(
    message.id,
    "टांडा & बस",
    access,
    async (url, init) => {
      calls++;
      assert.equal(url, "https://graph.facebook.com/v27.0/987_1/comments");
      assert.equal(init.method, "POST");
      assert.equal(init.redirect, "error");
      assert.equal(init.headers.Authorization, "Bearer " + access);
      assert.equal(init.body.get("message"), "टांडा & बस");
      assert.ok(!init.body.has("access_token"));
      return Response.json({ id: "987_17", extra: "ignore" });
    },
  );
  assert.deepEqual(result, { id: "987_17" });
  assert.equal(calls, 1);
  await assert.rejects(
    postPageReply("../bad", "x", access, () => assert.fail()),
  );
  for (const [status, data] of [
    [200, {}],
    [200, { id: message.id }],
    [200, { id: "wrong" }],
    [502, { error: { code: 200 } }],
    [400, { error: { code: 1 } }],
  ])
    assert.equal(
      await postPageReply(message.id, "test", access, async () =>
        Response.json(data, { status }),
      ),
      null,
    );
  assert.deepEqual(
    await postPageReply(message.id, "test", access, async () =>
      Response.json({ error: { code: 200 } }, { status: 403 }),
    ),
    { rejected: true },
  );
});

async function delivery() {
  const db = await commentStore();
  await importThread(db, () => ({ data: [message] }));
  const item = {
    id: 7,
    revision: 4,
    state: "Approved",
    kind: "Reply",
    platform: "Facebook",
    facebook_comment: [page.id, original.id, message.id].join(":"),
    body: "समिति का उत्तर",
    incoming: message.message,
  };
  const input = {
    action: "facebookSendReply",
    id: 7,
    revision: 4,
    pageId: page.id,
    pageRevision: db.row.revision,
    confirmed: true,
  };
  const live = { ...message, can_comment: true, is_private: false };
  const replies = { data: [] };
  const calls = [];
  const client = {
    async query(sql, args) {
      calls.push(sql);
      if (sql.includes("SELECT * FROM items")) return { rows: [{ ...item }] };
      if (sql.startsWith("UPDATE items")) {
        item.revision++;
        if (sql.includes("'Unconfirmed'"))
          item.facebook_delivery = "Unconfirmed";
        if (sql.includes("'Rejected'")) item.facebook_delivery = "Rejected";
        if (sql.includes("'Shared'"))
          Object.assign(item, {
            state: "Shared",
            facebook_delivery: "Sent",
            facebook_reply_id: args[1],
            permalink: args[2],
          });
        return;
      }
      if (sql === "BEGIN" || sql === "COMMIT") return;
      return db.query(sql, args);
    },
  };
  const writes = [];
  function run(
    result = { id: "987_88" },
    actor = admin,
    auth = async () => admin,
  ) {
    return sendFacebookReply(
      client,
      actor,
      input,
      auth,
      (path, fields, bearer) => {
        if (path === "me") return directGraph(path, fields, bearer);
        if (path === message.id) return live;
        assert.equal(path, message.id + "/comments");
        return replies;
      },
      async (...args) => {
        writes.push(args);
        if (result instanceof Error) throw result;
        return result;
      },
    );
  }
  return { db, item, input, live, replies, calls, writes, run };
}
test("writes require admin, exact confirmation, matching revision and approved linked text", async () => {
  const fixture = await delivery();
  for (const role of ["Creator", "Reviewer", "Viewer"])
    await assert.rejects(
      fixture.run(undefined, { ...admin, role }),
      (e) => e.status === 403,
    );
  for (const change of [
    { confirmed: false },
    { body: "override" },
    { pageRevision: 99 },
    { pageId: "9" },
    { revision: 5 },
  ]) {
    const q = await delivery();
    Object.assign(q.input, change);
    await assert.rejects(q.run(), PageError);
    assert.equal(q.writes.length, 0);
  }
  for (const change of [
    { state: "Draft" },
    { state: "In review" },
    { state: "Shared" },
    { facebook_comment: null },
    { platform: "X" },
    { kind: "Post" },
    { body: "PNR 1234567890" },
    { incoming: "other" },
  ]) {
    const q = await delivery();
    Object.assign(q.item, change);
    await assert.rejects(q.run(), PageError);
    assert.equal(q.writes.length, 0);
  }
});
test("changed comments, duplicates, incomplete reads and revoked sessions fail closed", async () => {
  for (const change of [
    { id: "9" },
    { can_comment: false },
    { message: "edited" },
    { is_private: true },
  ]) {
    const q = await delivery();
    Object.assign(q.live, change);
    await assert.rejects(q.run(), PageError);
    assert.equal(q.writes.length, 0);
  }
  for (const change of [
    { data: [{ from: page }] },
    { data: [{}] },
    { paging: { next: "hidden" } },
  ]) {
    const q = await delivery();
    Object.assign(q.replies, change);
    await assert.rejects(q.run(), PageError);
    assert.equal(q.writes.length, 0);
  }
  const q = await delivery();
  await assert.rejects(
    q.run(undefined, admin, async () => ({ ...admin, role: "Viewer" })),
    PageError,
  );
  assert.equal(q.writes.length, 0);
});
test("success stores reply ID and link, marks the comment, and blocks replay", async () => {
  const q = await delivery();
  await q.run();
  assert.deepEqual(q.writes, [[message.id, q.item.body, access]]);
  assert.equal(q.item.facebook_reply_id, "987_88");
  assert.match(q.item.permalink, /comment_id=1&reply_comment_id=88$/);
  assert.equal(q.item.state, "Shared");
  assert.ok(q.db.row.comment_threads[original.id].comments[0].replyCheck.found);
  q.input.revision = q.item.revision;
  await assert.rejects(q.run(), PageError);
  assert.equal(q.writes.length, 1);
});
test("ambiguous sends stay blocked and explicit rejections need a fresh confirmation", async () => {
  for (const result of [null, new Error("lost response"), { rejected: true }]) {
    const q = await delivery();
    await q.run(result);
    assert.ok(q.calls.indexOf("COMMIT") > 0);
    assert.equal(q.item.state, "Approved");
    await assert.rejects(q.run(), PageError);
    q.input.revision = q.item.revision;
    if (result?.rejected) {
      await q.run();
      assert.equal(q.writes.length, 2);
    } else {
      assert.equal(q.item.facebook_delivery, "Unconfirmed");
      await assert.rejects(q.run(), PageError);
      assert.equal(q.writes.length, 1);
    }
  }
});

test("publishing grants are checked at confirmation and never assumed on a failed lookup", async () => {
  for (const status of ["declined", "granted", "unavailable"]) {
    const db = await connected();
    await facebookAction(
      db,
      admin,
      { ...confirm, revision: 2 },
      (path, ...args) => {
        if (path !== "me/permissions") return directGraph(path, ...args);
        if (status === "unavailable") throw new Error("private");
        return { data: [{ permission: "pages_manage_posts", status }] };
      },
    );
    assert.equal(
      db.row.post_grant,
      status === "unavailable" ? null : status === "granted",
    );
    assert.equal(db.row.status, "Verified");
  }
});

async function postFixture(images = []) {
  const db = await connected();
  const item = {
    id: 81,
    kind: "Post",
    platform: "Facebook",
    body: "टांडा की मांग 🚆",
    state: "Approved",
    revision: 5,
    source: "private",
    title: "internal title",
  };
  const files = images.map((id) => {
    const image = Buffer.from("test-photo-" + id);
    return {
      id,
      format: "jpeg",
      image_hash: createHash("sha256").update(image).digest("hex"),
      image,
      bytes: image.length,
    };
  });
  const request = {
    action: "facebookPublishPost",
    pageId: page.id,
    pageRevision: db.row.revision,
    confirmed: true,
    id: item.id,
    revision: item.revision,
    images,
  };
  const calls = [];
  const sqlLog = [];
  const state = { db, item, request, files, calls, sqlLog, duplicate: false };
  const client = {
    async query(sql, values = []) {
      sqlLog.push(sql);
      if (sql.includes("FROM facebook_connection"))
        return { rows: [{ ...db.row }] };
      if (sql.startsWith("SELECT * FROM items")) return { rows: [{ ...item }] };
      if (sql.startsWith("SELECT m.id")) return { rows: files };
      if (sql.startsWith("SELECT 1 FROM items"))
        return { rowCount: Number(state.duplicate) };
      if (sql.includes("FROM media WHERE id="))
        return { rows: files.filter((f) => f.id === values[0]) };
      if (sql.startsWith("UPDATE items")) {
        item.revision++;
        if (sql.includes("'Sent'"))
          Object.assign(item, {
            state: "Shared",
            facebook_delivery: "Sent",
            facebook_post_id: values[1],
            permalink: values[2],
          });
        else
          item.facebook_delivery = sql.includes("'Rejected'")
            ? "Rejected"
            : "Unconfirmed";
        return;
      }
      if (sql.startsWith("INSERT INTO events")) {
        db.events.push(values[2]);
        return;
      }
      if (!["COMMIT", "BEGIN"].includes(sql)) assert.fail(sql);
    },
  };
  state.run = ({
    patch = {},
    actor = admin,
    reauth = async () => admin,
    read = directGraph,
    reply,
  } = {}) =>
    publishFacebookPost(
      client,
      actor,
      { ...request, ...patch },
      reauth,
      read,
      async (url, options) => {
        calls.push({ url, ...options, committed: sqlLog.includes("COMMIT") });
        if (reply) return reply(url, options, calls.length);
        return Response.json({
          id: url.endsWith("/photos")
            ? String(200 + calls.length)
            : page.id + "_123",
        });
      },
    );
  return state;
}

test("text, one and four photos use only approved data in order with one guarded public write", async () => {
  for (const images of [[], [32], [7, 4, 8, 1]]) {
    const f = await postFixture(images);
    const result = await f.run();
    assert.equal(f.item.state, "Shared");
    assert.equal(f.item.facebook_post_id, page.id + "_123");
    assert.equal(
      f.item.permalink,
      "https://www.facebook.com/" + page.id + "/posts/123",
    );
    assert.equal(f.calls.length, images.length + 1);
    const feed = f.calls.at(-1);
    assert.equal(feed.committed, true);
    assert.equal(
      feed.url,
      "https://graph.facebook.com/v27.0/" + page.id + "/feed",
    );
    assert.equal(feed.body.get("message"), f.item.body);
    for (const call of f.calls) {
      assert.equal(call.headers.Authorization, "Bearer " + access);
      assert.equal(call.method, "POST");
      assert.equal(call.redirect, "error");
      assert.equal(call.cache, "no-store");
      assert.doesNotMatch(call.url, /token|proof/);
    }
    for (const [i, file] of f.files.entries()) {
      const call = f.calls[i];
      assert.equal(
        call.url,
        "https://graph.facebook.com/v27.0/" + page.id + "/photos",
      );
      assert.equal(call.body.get("published"), "false");
      assert.equal(call.body.get("source").name, "photo.jpeg");
      assert.equal(await call.body.get("source").text(), file.image.toString());
      assert.equal(call.body.has("message"), false);
      assert.equal(call.body.has("url"), false);
      assert.deepEqual(JSON.parse(feed.body.get("attached_media[" + i + "]")), {
        media_fbid: String(201 + i),
      });
    }
    assert.doesNotMatch(feed.body.toString(), /title|source|token|private/);
    assert.doesNotMatch(
      JSON.stringify([result, f.db.events]),
      /token|private|test-photo/,
    );
    await assert.rejects(
      f.run({ patch: { revision: f.item.revision } }),
      /unsent/,
    );
    assert.equal(f.calls.length, images.length + 1);
  }
});

test("post checks block invalid roles, unapproved versions, missing grants, forged attachments and duplicate content before Meta", async () => {
  for (const [item, patch, actor, grant, dup] of [
    [{ state: "Draft" }],
    [{ state: "Shared" }],
    [{ kind: "Reply" }],
    [{ platform: "X" }],
    [{ body: "PNR 1234567890" }],
    [{ facebook_post_id: "9" }],
    [{ facebook_delivery: "Unconfirmed" }],
    [{ permalink: "https://facebook.com" }],
    [{}, { revision: 4 }],
    [{}, { pageId: "8" }],
    [{}, { pageRevision: 6 }],
    [{}, { confirmed: false }],
    [{}, { body: "replacement" }],
    [{}, { images: [4, 3] }],
    [{}, { images: [3, 4, 5, 6, 7] }],
    [{}, {}, { ...admin, role: "Reviewer" }],
    [{}, {}, admin, false],
    [{}, {}, admin, null],
    [{}, {}, admin, true, true],
  ]) {
    const f = await postFixture([3, 4]);
    Object.assign(f.item, item);
    if (grant !== undefined) f.db.row.post_grant = grant;
    f.duplicate = dup;
    let reads = 0;
    await assert.rejects(
      f.run({
        patch,
        actor,
        read: () => {
          reads++;
          return page;
        },
      }),
      PageError,
    );
    assert.equal(reads, 0);
    assert.equal(f.calls.length, 0);
  }
});

test("failed, incomplete, repeated or corrupt photos never produce a partial public post", async () => {
  for (const mode of [
    "corrupt",
    "repeat",
    "missing",
    "error",
    "timeout",
    "unexpected",
  ]) {
    const f = await postFixture([2, 3]);
    if (mode === "corrupt") f.files[1].image_hash = "changed";
    const attempt = f.run({
      reply: (_url, _opts, i) => {
        if (i === 1 || mode === "repeat") return Response.json({ id: "7" });
        if (mode === "timeout") throw Error("sensitive network error");
        if (mode === "unexpected")
          return Response.json({ id: "9", post_id: "12" });
        if (mode === "missing") return Response.json({});
        return Response.json({ error: { code: 200 } }, { status: 403 });
      },
    });
    if (mode === "unexpected") {
      await attempt;
      assert.equal(f.item.facebook_delivery, "Unconfirmed");
    } else await assert.rejects(attempt, PageError);
    assert.ok(f.calls.every((call) => call.url.endsWith("/photos")));
    assert.equal(f.item.state, "Approved");
  }
});

test("post confirmation rechecks the session, Page and immutable caption", async () => {
  for (const mode of ["actor", "page", "text", "name"]) {
    const f = await postFixture();
    await assert.rejects(
      f.run({
        read: () => (mode === "name" ? { ...page, name: "other" } : page),
        reauth: async () => {
          if (mode === "actor") return { ...admin, id: 12 };
          if (mode === "page") f.db.row.revision++;
          if (mode === "text") f.item.body = "changed";
          return admin;
        },
      }),
      PageError,
    );
    assert.equal(f.calls.length, 0);
  }
});

test("missing receipts, lost responses, foreign IDs and transient rejections block retries", async () => {
  for (const reply of [
    () => Response.json({}),
    () => {
      throw Error("timeout");
    },
    () => Response.json({ id: "99_123" }),
    () =>
      Response.json(
        { error: { code: 200, is_transient: true } },
        { status: 400 },
      ),
    () => Response.json({ error: { code: 100 } }, { status: 500 }),
  ]) {
    const f = await postFixture();
    await f.run({ reply });
    assert.equal(f.item.facebook_delivery, "Unconfirmed");
    await assert.rejects(
      f.run({ patch: { revision: f.item.revision } }),
      /unsent/,
    );
    assert.equal(f.calls.length, 1);
  }
});

test("an explicit permission rejection permits only a fresh, confirmed post attempt", async () => {
  const f = await postFixture();
  await f.run({
    reply: () => Response.json({ error: { code: 200 } }, { status: 403 }),
  });
  assert.equal(f.item.facebook_delivery, "Rejected");
  await assert.rejects(f.run(), /unsent/);
  await f.run({ patch: { revision: f.item.revision } });
  assert.equal(f.calls.length, 2);
  assert.equal(f.item.facebook_delivery, "Sent");
});

function analytics(db, read, override = {}) {
  return facebookAction(
    db,
    admin,
    {
      action: "facebookAnalytics",
      pageId: page.id,
      revision: db.row.revision,
      ...override,
    },
    read,
  );
}
function analyticsGraph(path, fields, bearer, deadline, cursor, period) {
  assert.equal(bearer, access);
  assert.equal(cursor, undefined);
  if (path === "me")
    return fields === "id,name" ? page : { id: page.id, followers_count: 112 };
  if (path === page.id + "/insights") {
    assert.ok(["week", "days_28"].includes(period));
    const unique = fields === "page_total_media_view_unique";
    assert.ok(unique || fields === "page_media_view");
    return {
      data: [
        {
          name: fields,
          period,
          values: [
            {
              value: unique ? 0 : period === "week" ? 60 : 270,
              end_time: "2026-12-29T08:00:00+0000",
            },
            { value: 20, end_time: "2026-12-28T08:00:00+0000" },
          ],
        },
      ],
    };
  }
  assert.equal(path, page.id + "/published_posts");
  const other = page.id + "_986";
  if (fields.includes("insights.")) {
    const name = fields.includes("(post_media_view)")
      ? "post_media_view"
      : "post_total_media_view_unique";
    const row = (id, value) => ({
      id,
      insights: { data: [{ name, period: "lifetime", values: [{ value }] }] },
    });
    return {
      data: [
        row(other, 15),
        row("901_999", 999),
        row(original.id, name === "post_media_view" ? 32 : 0),
      ],
    };
  }
  return {
    data: [
      original,
      { ...original, id: other, created_time: "2026-12-28T21:00:00+0000" },
    ],
    paging: { next: "private cursor" },
  };
}

test("analytics uses the latest Meta window and matches lifetime metrics by ID without replacing the inbox", async () => {
  const db = await connected();
  db.row.feed = [{ id: "feed" }];
  db.row.comment_threads = { feed: { synced: "saved" } };
  await analytics(db, analyticsGraph);
  const r = db.row.analytics;
  assert.equal(r.followers, 112);
  assert.deepEqual(r.week.views, {
    value: 60,
    end: "2026-12-29T08:00:00.000Z",
  });
  assert.equal(r.days_28.views.value, 270);
  assert.equal(r.days_28.unique.value, 0);
  assert.deepEqual(
    r.posts.map((p) => [p.id, p.views, p.unique, p.shares]),
    [
      [original.id, 32, 0, 0],
      [page.id + "_986", 15, 15, 0],
    ],
  );
  assert.doesNotMatch(
    JSON.stringify(r),
    /private|fbcdn|token-for-test|901_999/,
  );
  assert.deepEqual(db.row.feed, [{ id: "feed" }]);
  assert.deepEqual(db.row.comment_threads, { feed: { synced: "saved" } });
});
test("basic analytics skips Insights calls on pre-upgrade connections or missing grants", async () => {
  for (const grant of [null, false]) {
    const db = await connected();
    db.row.insights_grant = grant;
    const paths = [];
    await analytics(db, (...args) => {
      paths.push(args[0]);
      return analyticsGraph(...args);
    });
    assert.deepEqual(paths, ["me", page.id + "/published_posts", "me"]);
    const r = db.row.analytics;
    assert.equal(r.posts[0].reactions, 7);
    assert.equal(r.posts[0].views, null);
    assert.equal(r.followers, 112);
    assert.deepEqual(r.week, { views: null, unique: null });
  }
});
test("analytics rejects foreign profiles, wrong periods, duplicate and negative counts independently", async () => {
  const db = await connected();
  await analytics(db, (...args) => {
    const [path, fields] = args;
    const r = analyticsGraph(...args);
    if (fields === "id,followers_count")
      return { id: "1", followers_count: 828 };
    if (fields === "page_media_view") throw new PageError("denied", 403, true);
    if (fields === "page_total_media_view_unique" && args[5] === "days_28")
      r.data[0].period = "day";
    if (fields.includes("(post_media_view)")) {
      r.data.push(r.data[2]);
      r.data[0].insights.data[0].values[0].value = -1;
    }
    return r;
  });
  const r = db.row.analytics;
  assert.equal(r.followers, null);
  assert.equal(r.week.views, null);
  assert.equal(r.week.unique.value, 0);
  assert.equal(r.days_28.unique, null);
  assert.deepEqual(
    r.posts.map((p) => [p.views, p.unique]),
    [
      [null, 0],
      [null, 15],
    ],
  );
});
test("stale analytics reads stop locally, failed refreshes preserve the snapshot and disconnect clears it", async () => {
  const db = await connected();
  await analytics(db, analyticsGraph);
  const saved = structuredClone(db.row.analytics);
  for (const override of [{ revision: 1 }, { pageId: "987654321" }])
    await assert.rejects(
      analytics(db, () => assert.fail(), override),
      (e) => e.status === 409,
    );
  for (const expired of [false, true]) {
    const result = await analytics(db, (...args) => {
      if (!expired && args[0] === page.id + "/published_posts")
        return { data: "bad" };
      if (expired && args[1] === "page_media_view")
        throw new PageError("expired", 400, true);
      return analyticsGraph(...args);
    });
    assert.match(result.connectionError, /Saved data unchanged/);
    assert.deepEqual(db.row.analytics, saved);
  }
  assert.equal(db.row.status, "Reconnect");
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
  assert.equal(db.row.analytics, null);
  assert.equal(db.row.insights_grant, null);
});

test("older posts use bounded cursor reads, align optional metrics by ID and never store paging links", async () => {
  const db = await connected();
  const calls = [];
  await analytics(db, (path, fields, bearer, deadline, cursor, period) => {
    if (!path.endsWith("/published_posts"))
      return analyticsGraph(path, fields, bearer, deadline, cursor, period);
    assert.equal(bearer, access);
    const i = Number(cursor?.slice(1) ?? 0);
    const ids = Array.from(
      { length: 25 },
      (_, j) => page.id + "_" + (i * 25 + j),
    );
    if (fields.includes("insights.metric(")) {
      const name = fields.includes("(post_media_view)")
        ? "post_media_view"
        : "post_total_media_view_unique";
      return {
        data: ids
          .reverse()
          .map((id) => ({
            id,
            insights: {
              data: [
                {
                  name,
                  period: "lifetime",
                  values: [{ value: Number(id.split("_")[1]) }],
                },
              ],
            },
          })),
      };
    }
    calls.push(cursor);
    return {
      data: ids.map((id) => ({ ...original, id })),
      paging: {
        next: "https://invalid.test/never",
        cursors: { after: "c" + (i + 1) },
      },
    };
  });
  assert.deepEqual(calls, [undefined, "c1", "c2", "c3"]);
  const report = db.row.analytics;
  assert.equal(report.posts.length, 100);
  assert.equal(report.posts[98].views, 98);
  assert.equal(report.more, true);
  assert.doesNotMatch(JSON.stringify(report), /invalid.test|cursor/);
});
test("overlapping pages and a repeated cursor do not inflate totals or loop", async () => {
  const db = await connected();
  db.row.insights_grant = false;
  let calls = 0;
  await analytics(db, (...args) => {
    if (args[0] === "me") return analyticsGraph(...args);
    calls++;
    return {
      data: [original],
      paging: { next: "ignored", cursors: { after: "same" } },
    };
  });
  assert.equal(calls, 2);
  assert.equal(db.row.analytics.posts.length, 1);
  assert.equal(db.row.analytics.more, true);
});
test("team labels are local, revision guarded and validated, survive a refresh and can be reset", async () => {
  const db = await connected();
  await analytics(db, analyticsGraph);
  const classify = (label, overrides = {}) =>
    facebookAction(
      db,
      admin,
      {
        action: "facebookClassify",
        pageId: page.id,
        post: original.id,
        revision: db.row.revision,
        label,
        ...overrides,
      },
      () => assert.fail("classification must not call Meta"),
    );
  const label = { stations: ["Tanda", "Katehari"], project: "line" };
  for (const item of [
    { ...label, stations: ["invalid"] },
    { ...label, project: "private" },
    { ...label, stations: ["Tanda", "Tanda"] },
    { ...label, caption: "bad" },
  ])
    await assert.rejects(classify(item));
  for (const item of [
    { post: "123_99" },
    { post: page.id + "_101" },
    { pageId: "123" },
    { revision: 1 },
  ])
    await assert.rejects(classify(label, item), (e) => e.status === 409);
  await classify(label);
  const before = db.row.analytics;
  const now = Date.now();
  before.asOf = new Date(now - 86400000).toISOString();
  before.followers = 109;
  before.history = [{ day: "2000-01-01", followers: 3 }];
  await analytics(db, analyticsGraph);
  await analytics(db, analyticsGraph);
  const report = db.row.analytics;
  assert.deepEqual(report.tags[original.id], label);
  assert.deepEqual(
    report.history.map((h) => h.followers),
    [109, 112],
  );
  await classify(null);
  assert.deepEqual(db.row.analytics.tags, {});
  await classify({ stations: [], project: null });
  assert.deepEqual(db.row.analytics.tags[original.id].stations, []);
});

test("new comment sync preserves assignments and arrival numbers but invalidates edited reply checks", async () => {
  const db = await commentStore();
  db.row.inbox_seq = 10;
  await importThread(db, () => ({ data: [message] }));
  const first = db.row.comment_threads[original.id].comments[0];
  assert.equal(first.arrival, 11);
  Object.assign(first, {
    assignee: 9,
    assignmentVersion: 2,
    replyCheck: { found: true, checked: "old" },
  });
  db.row.inbox_seq = 11;
  await importThread(db, () => ({
    data: [
      { ...message, message: "edited" },
      { ...message, id: "987_99" },
    ],
  }));
  const rows = db.row.comment_threads[original.id].comments;
  const edited = rows.find((r) => r.id === message.id);
  assert.equal(edited.arrival, 11);
  assert.equal(edited.assignee, 9);
  assert.equal(edited.assignmentVersion, 2);
  assert.equal(edited.replyCheck, undefined);
  assert.equal(rows.find((r) => r.id === "987_99").arrival, 12);
});

test("reply checks distinguish complete negatives, missing actors, page limits and positive evidence", async () => {
  const db = await commentStore();
  await importThread(db, () => ({ data: [message] }));
  const batch = { action: "facebookCheckBatch", commentIds: [message.id] };
  for (const [payload, matched, incomplete] of [
    [{ data: [] }, 0, 0],
    [{ data: [{ is_private: true }] }, 0, 0],
    [{ data: [{}] }, 0, 1],
    [{ data: Array(50).fill({ from: { id: "888" } }) }, 0, 1],
    [{ data: [], paging: { next: "never follow" } }, 0, 1],
    [{ data: [{ from: { id: page.id }, is_private: false }, {}] }, 1, 0],
  ]) {
    const response = await probe(db, () => payload, batch);
    assert.deepEqual(response, { checked: 1, matched, incomplete });
    const check = db.row.comment_threads[original.id].comments[0].replyCheck;
    assert.equal(check.found, !!matched);
    assert.equal(check.complete, !incomplete && !matched);
    // An ISO timestamp may legitimately end in .888Z. Only the three public fields may survive.
    assert.deepEqual(check, {
      checked: new Date(check.checked).toISOString(),
      found: !!matched,
      complete: !incomplete && !matched,
    });
  }
});
test("denied and rate limited batches stop without replacing the last good check", async () => {
  const db = await commentStore();
  await importThread(db, () => ({ data: [message] }));
  await probe(db, () => ({ data: [{ from: { id: page.id } }] }));
  const prior = structuredClone(db.row.comment_threads);
  for (const status of [403, 429]) {
    await assert.rejects(
      probe(
        db,
        () => {
          throw new PageError("Stopped", status);
        },
        {
          action: "facebookCheckBatch",
          commentIds: [message.id],
        },
      ),
      (e) => e.status === status,
    );
    assert.deepEqual(db.row.comment_threads, prior);
  }
});

test("self detection uses exact IDs only and omits matched bodies and raw actors", async () => {
  const db = await commentStore();
  const raw = { ...message, from: page, message: "own text" };
  await importThread(db, () => ({
    data: [raw, {...raw, from: null}, {...message,id:"987_2",from:{name:page.name,id:"88888888888"}},
      {...message,id:"987_3",from:{id:55}}, {...message,id:"987_4",from:null}],
  }));
  const thread = () => db.row.comment_threads[original.id];
  assert.equal(thread().comments[0].own,"Page");
  assert.equal(thread().comments[1].own,undefined);
  assert.equal(thread().comments[2].authorUnknown,true);
  assert.equal(thread().comments[3].authorUnknown,true);
  assert.doesNotMatch(JSON.stringify(thread()),/own text|88888888888|Samiti/);
  await importThread(db, () => ({data:[message]}));
  assert.equal(thread().comments[0].own,"Page");
  await assert.rejects(checkComment(db, [page.id, original.id, message.id].join(":"),message.message), {status:409});
  await assert.rejects(probe(db, () => assert.fail()), {status:409});
});

test("verified profile link is optional, scoped to a manager and keeps the Page token intact", async () => {
  const db = await commentStore();
  const actor = "171717171717";
  const before = db.row.secret;
  const request = { action:"facebookLinkProfile", token, pageId:page.id, revision:db.row.revision, version:0 };
  const provider = (path,fields,bearer) =>
    path==="me" && fields==="id" && bearer===token ? {id:actor} : directGraph(path,fields,bearer);
  await assert.rejects(facebookAction(db, {...admin, role:"Reviewer"},request,()=>assert.fail()),{status:403});
  await assert.rejects(facebookAction(db,admin,request,()=>({...page,id:"43"})),{status:409});
  await facebookAction(db,admin,request,provider);
  assert.match(db.row.profile_match,/^[a-f0-9]{64}$/);
  assert.deepEqual(db.row.secret,before);
  await assert.rejects(facebookAction(db,admin,request,()=>assert.fail()),{status:409});
  const load = () => ({data:[{...message,from:{id:actor},message:"profile text"}]});
  await importThread(db,load);
  assert.equal(db.row.comment_threads[original.id].comments[0].own,"Profile");
  assert.doesNotMatch(JSON.stringify([db.row,db.events]),/171717171717|temporary-token-for-test|profile text/);
  await facebookAction(db,admin,{action:"facebookUnlinkProfile",pageId:page.id,revision:db.row.revision,version:1},()=>assert.fail());
  assert.equal(db.row.profile_match,null);
  await importThread(db,load);
  assert.equal(db.row.comment_threads[original.id].comments[0].own,undefined);
});

test("manually hiding is admin only, reversible and survives a comment sync", async () => {
  const db = await commentStore();
  await importThread(db,()=>({data:[message]}));
  const thread = () => db.row.comment_threads[original.id];
  const cmd = { action:"facebookOwnComment", pageId:page.id, revision:db.row.revision,
    postId:original.id, commentId:message.id, version:0, synced:thread().synced, hide:true };
  for (const role of ["Viewer","Creator","Reviewer"])
    await assert.rejects(manageInbox(db,{...admin,role},cmd),{status:403});
  await manageInbox(db,admin,cmd);
  await assert.rejects(manageInbox(db,admin,cmd),{status:409});
  await importThread(db,()=>({data:[message]}));
  assert.equal(thread().comments[0].own,"Manual");
  await assert.rejects(checkComment(db,[page.id,original.id,message.id].join(":"),message.message),{status:409});
  await manageInbox(db,admin,{...cmd,synced:thread().synced,hide:false,version:1});
  assert.equal(thread().comments[0].own,undefined);
  assert.equal(thread().comments[0].text,message.message);
});

test("saved hidden comments and fresh Page matches prevent direct replies",async () => {
  const f = await delivery();
  f.live.from=page;
  await assert.rejects(f.run(),{status:409});
  assert.equal(f.writes.length,0);
  delete f.live.from;
  f.db.row.comment_threads[original.id].comments[0].own="Manual";
  await assert.rejects(f.run(),{status:409});
  assert.equal(f.writes.length,0);
});

test("personal checks require a complete visible comment, current versions and the signed-in member", async () => {
  const target = { id: message.id, text: message.message, authorUnknown: true };
  const thread = { synced: new Date().toISOString(), comments: [target] };
  const cmd = {
    action: "facebookAuthorReview", pageId: page.id, revision: 5, postId: original.id,
    commentId: message.id, version: 0, synced: thread.synced, profileVersion: 2,
    reviewVersion: 0, checked: true,
  };
  const writes = [];
  const db = {
    async query(sql, args) {
      if (sql.includes("FROM facebook_connection")) {
        assert.match(sql, /FOR UPDATE/);
        return { rows: [{ thread, profile_version: 2 }] };
      }
      assert.match(sql, /facebook_author_reviews/);
      writes.push(args);
      return { rowCount: writes.length === 1 ? 1 : 0, rows: [{ checked: true, version: 1 }] };
    },
  };
  const member = { id: 17, role: "Viewer" };
  const mark = (extra = {}) => manageInbox(db, member, { ...cmd, ...extra });
  await assert.rejects(mark({ member: 99 }));
  for (const extra of [{ synced: "old" }, { version: 1 }, { profileVersion: 1 }, { commentId: "987_3" }])
    await assert.rejects(mark(extra), { status: 409 });
  for (const fields of [{ own: "Page" }, { own: "Profile" }, { own: "Manual" },
                         { hidden: true }, { truncated: true }, { text: "  " }]) {
    thread.comments = [{ ...target, ...fields }];
    await assert.rejects(mark(), { status: 409 });
  }
  thread.comments = [target];
  assert.equal(writes.length, 0);
  assert.equal((await mark()).review.checked, true);
  assert.deepEqual(writes, [[page.id, original.id, message.id, member.id]]);
  await assert.rejects(mark(), { status: 409 });
  await assert.rejects(mark({ checked: false, reviewVersion: 3 }), { status: 409 });
  assert.deepEqual(writes.at(-1), [...writes[0], false, 3]);
});

test("resync keeps unchanged reviews, resets edits and drops absent or own comments", async () => {
  const db = await commentStore();
  const query = db.query.bind(db);
  const calls = [];
  db.query = async (sql, args) => {
    if (sql.includes("facebook_author_reviews")) calls.push([sql.split(" ")[0], ...args]);
    return query(sql, args);
  };
  const run = async (data) => {
    calls.length = 0;
    await importThread(db, () => ({ data }));
    return calls;
  };
  const keep = ["DELETE", page.id, original.id, [message.id]];
  const drop = ["DELETE", page.id, original.id, []];
  const reset = ["UPDATE", page.id, original.id, [message.id]];
  await run([message]);
  assert.deepEqual(await run([message]), [keep]);
  const edit = { ...message, message: "किस दिन?" };
  assert.deepEqual(await run([edit]), [keep, reset]);
  assert.deepEqual(await run([{ ...edit, from: { id: "92711" } }]), [keep, reset]);
  assert.deepEqual(await run([{ ...edit, from: page }]), [drop]);
  await run([message]);
  assert.deepEqual(await run([]), [drop]);
});

test("team moderation is local, versioned and separate from private checks", async () => {
  const db = await commentStore();
  const load = () => ({data: [message]});
  await importThread(db, load);
  const thread = () => db.row.comment_threads[original.id];
  const cmd = {action:"facebookModerate", pageId:page.id, revision:db.row.revision,
    postId:original.id, commentId:message.id, version:0, synced:thread().synced,
    decision:"Ignore", decisionVersion:0};
  for (const role of ["Creator","Viewer"])
    await assert.rejects(manageInbox(db,{...admin,role},cmd),{status:403});
  for (const invalid of [{synced:"old"},{decisionVersion:1},{decision:"Restore"},{pageId:"44"}])
    await assert.rejects(manageInbox(db,admin,{...cmd,...invalid}),{status:409});
  await manageInbox(db,{...admin,role:"Reviewer"},cmd);
  await assert.rejects(manageInbox(db,admin,cmd),{status:409});
  assert.equal(thread().comments[0].moderation.action,"Ignore");
  assert.equal(db.row.decisions.length,1);
  assert.ok(!JSON.stringify(db.row.decisions).includes(message.message));
  const key = [page.id, original.id, message.id].join(":");
  await assert.rejects(checkComment(db,key,message.message),{status:409});
  await importThread(db,load);
  assert.equal(thread().comments[0].moderation.action,"Ignore");
  await assert.rejects(importThread(db,()=>{throw new PageError("test",502)}),{status:502});
  assert.equal(thread().comments[0].moderation.action,"Ignore");
  await manageInbox(db,admin,{...cmd,version:1,decisionVersion:1,decision:"Restore",synced:thread().synced});
  await checkComment(db,key,message.message);
  assert.equal(thread().comments[0].replyCheck,undefined);
  await importThread(db,()=>({data:[{...message,message:"Edited content"}]}));
  assert.equal(thread().comments[0].moderation.action,"Changed");
  assert.equal(thread().comments[0].moderation.version,3);
  await assert.rejects(checkComment(db,key,"Edited content"),{status:409});
});

test("moderation blocks an approved direct send before any write, including the second lock",async()=>{
  for (const late of [false,true]) {
    const f = await delivery();
    const pause = () => { f.db.row.comment_threads[original.id].comments[0].moderation = { action: "Ignore" }; };
    if (!late) pause();
    await assert.rejects(f.run(undefined,admin,async()=>{pause();return admin}),{status:409});
    assert.equal(f.writes.length,0);
  }
});

test("import masks formatted private data before truncation and storage", async () => {
  const db = await commentStore();
  const samples = ["P.N.R.", "example @ example.invalid", "0000\u200b000000", "x".repeat(3200)+" पी एन आर"];
  await importThread(db,()=>({data:samples.map((text,i)=>({...message,id:String(104+i),message:text}))}));
  for (const c of db.row.comment_threads[original.id].comments) {
    assert.equal(c.hidden,true);
    assert.equal(c.text,"[Possible phone, PNR or email hidden]");
  }
});

test("a suspicious comment needs a team review before a single draft", async () => {
  const db = await commentStore();
  const text = "Free money";
  await importThread(db, () => ({ data: [{ ...message, message: text }] }));
  const key = [page.id, original.id, message.id].join(":");
  await assert.rejects(checkComment(db, key, text), { status: 409 });
  await manageInbox(db, admin, {
    action: "facebookModerate", pageId: page.id, revision: db.row.revision,
    postId: original.id, commentId: message.id, version: 0, decisionVersion: 0,
    synced: db.row.comment_threads[original.id].synced, decision: "Allow",
  });
  await checkComment(db, key, text);
});

test("a later Page author match pauses only the matching linked reply", async () => {
  const db = await commentStore();
  const updates = [];
  const query = db.query.bind(db);
  db.query = async (sql, params) => {
    if (sql.startsWith("UPDATE items SET comment_blocked")) updates.push(params);
    return query(sql, params);
  };
  const other = { ...message, id: "987_2" };
  await importThread(db, () => ({ data: [message, other] }));
  await importThread(db, () => ({ data: [{ ...message, from: page }, other] }));
  const key = [page.id, original.id, message.id].join(":");
  assert.deepEqual(updates, [[[key], true, true]]);
});
