import test from "node:test";
import assert from "node:assert/strict";
import { attribution } from "../lib/analytics.ts";
import { analyzeComment } from "../lib/assistant.ts";
import { inboxRows, responseStats, duration, matches } from "../lib/inbox.ts";
import { manageInbox, inboxSnapshot } from "../lib/facebook.ts";

const directory = ["Tanda", "Katehari", "Malipur"].map((station) => ({
  station,
  name: station,
  hindi: station,
}));
const posts = [
  {
    id: "88_1",
    text: "Tanda to Katehari",
    link: "https://www.facebook.com/88/posts/1",
  },
  {
    id: "88_2",
    text: "Tanda demand",
    link: "https://www.facebook.com/88/posts/2",
  },
];
const comments = [
  "सब झूठ है",
  "पानी की समस्या है",
  "कौन सी ट्रेन कब चलेगी?",
  "https://wa.me/test",
].map((text, i) => ({
  text,
  created: "2026-12-30T08:0" + i + ":00Z",
  id: String(i),
  arrival: i + 1,
}));
function setup() {
  const desk = {
    directory,
    facebook: { page_id: "88" },
    items: [],
    members: [
      { id: 2, active: true, role: "Creator" },
      { id: 4, active: false, role: "Reviewer" },
    ],
  };
  const data = {
    posts,
    seen: 2,
    threads: {
      "88_1": { comments: comments.slice(0, 2) },
      "88_2": { comments: comments.slice(2) },
    },
    tags: { "88_2": { stations: ["Malipur"] } },
  };
  return {
    desk,
    data,
    rows: () => inboxRows(desk, data, attribution, analyzeComment),
  };
}
test("current feed only, newest first, manual stations and unique composite comment keys", () => {
  const { rows, data } = setup();
  data.threads.old = { comments };
  data.threads["88_1"].comments.push(comments[0]);
  const list = rows();
  assert.deepEqual(
    list.map((r) => r.comment.id),
    ["3", "2", "1", "0"],
  );
  assert.deepEqual(list[0].keys, ["Malipur"]);
  assert.deepEqual(list[3].keys.sort(), ["Katehari", "Tanda"]);
  assert.equal(list.filter((r) => matches(r, "New")).length, 2);
  assert.equal(list.filter((r) => matches(r, "Negative")).length, 1);
  assert.equal(list.filter((r) => matches(r, "Complaints")).length, 1);
  assert.ok(matches(list[0], "Flagged"));
  assert.ok(matches(list[1], "Questions"));
});
test("team receipts and Page matches count once, no inferred response times for manual replies", () => {
  const { desk, rows, data } = setup();
  data.threads["88_1"].comments = comments
    .slice(0, 2)
    .map((c) => ({ ...c, replyCheck: { found: true } }));
  const item = {
    kind: "Reply",
    platform: "Facebook",
    state: "Shared",
    facebook_delivery: "Sent",
    facebook_reply_id: "123",
    updated: "2026-12-30T09:00:00Z",
  };
  desk.items = [
    { ...item, facebook_comment: "88:88_1:0" },
    { ...item, facebook_comment: "88:88_2:2", facebook_delivery: null },
  ];
  const list = rows();
  assert.deepEqual(responseStats(list), {
    team: 2,
    pageOnly: 1,
    pending: 1,
    rate: 75,
    measured: 1,
    median: 3600000,
  });
  assert.equal(list.filter((r) => matches(r, "Replied")).length, 3);
  assert.equal(list.filter((r) => matches(r, "Page only")).length, 1);
  assert.equal(responseStats([]).rate, null);
  assert.equal(duration(null), "—");
  assert.equal(duration(3600000), "1h 0m");
  desk.items[0].updated = "2025-01-01T00:00:00Z";
  assert.equal(responseStats(rows()).measured, 0);
});
test("disabled owners need reassignment, different posts cannot borrow replies", () => {
  const { data, rows, desk } = setup();
  data.threads["88_1"].comments = [
    { ...comments[0], assignee: 2 },
    { ...comments[1], assignee: 4 },
  ];
  desk.items = [
    {
      kind: "Reply",
      platform: "Facebook",
      state: "Shared",
      facebook_comment: "88:88_2:0",
    },
  ];
  const list = rows();
  assert.equal(list[3].owner, 2);
  assert.equal(list[2].owner, null);
  assert.equal(responseStats(list).pending, 4);
});
const assign = {
  action: "facebookAssignComment",
  pageId: "88",
  revision: 2,
  postId: "88_1",
  commentId: "0",
  synced: "s",
  version: 0,
  assignee: 2,
};
const me = { id: 1, role: "Reviewer" };
test("assignment validates team role, revision, saved target, current assignee and sync snapshot", async () => {
  let saved;
  const db = {
    async query(sql, args) {
      assert.doesNotMatch(sql, /secret|access_token/);
      if (sql.startsWith("SELECT comment_threads"))
        return {
          rows: [
            {
              thread: {
                synced: "s",
                comments: [{ ...comments[0], assignmentVersion: 0 }],
              },
            },
          ],
        };
      if (sql.startsWith("SELECT name"))
        return { rows: args[0] === 2 ? [{ name: "creator" }] : [] };
      if (sql.startsWith("UPDATE facebook_connection"))
        saved = JSON.parse(args[1]).comments[0];
      else assert.match(sql, /INSERT INTO events/);
    },
  };
  for (const role of ["Viewer", "Creator"])
    await assert.rejects(manageInbox(db, { ...me, role }, assign), {
      status: 403,
    });
  for (const patch of [
    { commentId: "3" },
    { version: 1 },
    { assignee: 77 },
    { synced: "old" },
  ])
    await assert.rejects(manageInbox(db, me, { ...assign, ...patch }), {
      status: 409,
    });
  assert.equal(saved, undefined);
  await manageInbox(db, me, assign);
  assert.equal(saved.assignee, 2);
  assert.equal(saved.assignmentVersion, 1);
  assert.equal(saved.text, comments[0].text);
  await assert.rejects(
    inboxSnapshot({ query: async () => ({ rows: [] }) }, me, "1"),
    { status: 409 },
  );
});
test("read markers are per user and may not advance beyond the loaded batch", async () => {
  const db = {
    query: async (sql, args) => {
      assert.match(sql, /greatest/);
      assert.equal(args[3], me.id);
      return { rowCount: Number(args[0] <= 5) };
    },
  };
  const mark = {
    action: "facebookInboxSeen",
    pageId: "88",
    revision: 2,
    through: 5,
  };
  assert.deepEqual(await manageInbox(db, me, mark), { seen: true });
  await assert.rejects(manageInbox(db, me, { ...mark, through: 6 }), {
    status: 409,
  });
});
