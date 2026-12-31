import test from "node:test";
import assert from "node:assert/strict";
import { attribution } from "../lib/analytics.ts";
import { analyzeComment } from "../lib/assistant.ts";
import {
  inboxRows,
  authorMatches,
  authorViews,
  responseStats,
  duration,
  matches,
  orderRows,
  checkState,
  replyBatches,
  batchEligible,
  batchSelection,
  batchSuggestion,
  privateReply,
  replyWarnings,
  selectable,
} from "../lib/inbox.ts";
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

test("pending checks group by post in fours without rechecking confirmed team replies", () => {
  const { desk, rows, data } = setup();
  const now = Date.parse("2026-12-31T09:00Z");
  const checked = new Date(now - 1000).toISOString();
  data.threads["88_1"] = {
    synced: "one",
    comments: Array.from({ length: 10 }, (_, i) => ({
      ...comments[0],
      id: "c" + i,
    })),
  };
  data.threads["88_2"].synced = "two";
  const entries = data.threads["88_1"].comments;
  entries[1].replyCheck = { checked, found: true };
  entries[2].replyCheck = { checked, found: false, complete: true };
  entries[3].replyCheck = { checked, found: false, complete: false };
  desk.items = [
    {
      kind: "Reply",
      platform: "Facebook",
      facebook_comment: "88:88_1:c0",
      state: "Shared",
    },
  ];
  const list = rows();
  const plan = replyBatches(list, "needed", now);
  assert.deepEqual(
    plan.map((b) => [b.postId, b.synced, b.commentIds.length]),
    [
      ["88_2", "two", 2],
      ["88_1", "one", 4],
      ["88_1", "one", 3],
    ],
  );
  assert.deepEqual(
    plan.flatMap((b) => b.commentIds),
    ["3", "2", "c3", "c4", "c5", "c6", "c7", "c8", "c9"],
  );
  assert.equal(
    replyBatches(list, "pending", now).flatMap((b) => b.commentIds).length,
    10,
  );
  const all = replyBatches(list, "all", now).flatMap((b) => b.commentIds);
  assert.ok(all.includes("c1") && !all.includes("c0"));
});
test("only complete, current visible reads qualify as no reply found", () => {
  const row = setup().rows()[0];
  row.comment = { ...row.comment };
  const checked = row.comment.created,
    now = Date.parse(checked);
  assert.equal(checkState(row, now), "unchecked");
  for (const complete of [false, undefined, true]) {
    row.comment.replyCheck = { checked, found: false, complete };
    assert.equal(matches(row, "No reply found", now), complete === true);
    assert.equal(matches(row, "Needs check", now), complete !== true);
    assert.equal(matches(row, "Incomplete", now), complete !== true);
  }
  assert.equal(checkState(row, now + 86399999), "clear");
  assert.equal(checkState(row, now + 86400000), "stale");
  assert.ok(matches(row, "24h+", now + 86400000));
  assert.ok(!matches(row, "24h+", now + 86399999));
  assert.ok(matches(row, "Needs check", now + 86400000));
});
test("priority is oldest pending question or complaint first, excluding spam and known replies", () => {
  const { rows, data } = setup();
  const list = rows();
  assert.deepEqual(
    orderRows(list, "priority").map((r) => r.comment.id),
    ["1", "2", "0", "3"],
  );
  assert.deepEqual(
    orderRows(list, "old").map((r) => r.comment.id),
    ["0", "1", "2", "3"],
  );
  assert.equal(list[0].comment.id, "3");
  data.threads["88_1"].comments[1] = {
    ...comments[1],
    replyCheck: { found: true },
  };
  data.threads["88_2"].comments[1] = {
    ...comments[3],
    text: "free money kaise milega?",
  };
  assert.deepEqual(
    rows()
      .filter((r) => matches(r, "Priority"))
      .map((r) => r.comment.id),
    ["2"],
  );
});
test("same words only warn on the same post, and do not merge or mark answered", () => {
  const { rows, data } = setup();
  data.threads["88_1"].comments.push({
    ...comments[1],
    id: "x",
    text: "पानी की  समस्या है!",
  });
  data.threads["88_2"].comments.push({ ...comments[1], id: "y" });
  const repeated = rows().filter((r) => matches(r, "Repeat text"));
  assert.deepEqual(
    repeated.map((r) => r.comment.id),
    ["1", "x"],
  );
  assert.ok(repeated.every((r) => r.pending));
  data.threads["88_1"].comments[2].hidden = true;
  assert.ok(!rows().some((r) => r.repeat));
});

const now22 = Date.parse("2026-12-31T05:00:00Z");
function candidate(text = "पानी की समस्या है") {
  const row = setup().rows()[0];
  return {
    ...row,
    analysis: analyzeComment(text),
    comment: {
      ...row.comment,
      text,
      hidden: false,
      truncated: false,
      replyCheck: {
        found: false,
        complete: true,
        checked: new Date(now22).toISOString(),
      },
    },
  };
}
test("batch selection needs a fresh complete negative Page check and no linked item", () => {
  const row = candidate();
  assert.ok(selectable(row, now22));
  assert.ok(!selectable({ ...row, item: { state: "Draft" } }, now22));
  assert.ok(!selectable({ ...row, pending: false }, now22));
  assert.ok(!selectable(row, now22 + 86400000));
  assert.ok(!selectable(row, now22 - 1));
  for (const change of [
    { complete: false },
    { found: true },
    { checked: "bad" },
  ]) {
    assert.ok(
      !batchEligible(
        {
          ...row.comment,
          replyCheck: { ...row.comment.replyCheck, ...change },
        },
        now22,
      ),
    );
  }
  assert.ok(!batchEligible({ ...row.comment, replyCheck: undefined }, now22));
});
test("batch eligibility excludes private, shortened, blank and suspicious comments", () => {
  for (const text of [
    "   ",
    "free money",
    "https://wa.me/test",
    "PNR 1234567890",
    "1234567890",
    "a@example.org",
  ]) {
    assert.equal(selectable(candidate(text), now22), false, text);
  }
  for (const flag of ["hidden", "truncated"]) {
    const row = candidate();
    row.comment[flag] = true;
    assert.ok(!selectable(row, now22));
    assert.equal(batchSuggestion(row), "");
  }
});
test("selection across filters stays unique and stops at ten in display order", () => {
  const rows = Array.from({ length: 14 }, (_, i) => ({
    ...candidate(),
    key: "c" + i,
  }));
  rows[0].item = {};
  const ids = batchSelection(rows, ["old", "c2"], now22);
  assert.deepEqual(ids, [
    "old",
    "c2",
    "c1",
    "c3",
    "c4",
    "c5",
    "c6",
    "c7",
    "c8",
    "c9",
  ]);
  assert.deepEqual(batchSelection(rows, ids, now22), ids);
  assert.deepEqual(batchSelection([], [], now22), []);
});
test("reply suggestions use comment context and avoid identifiers or promises", () => {
  for (const [input, expected] of [
    ["Great work!", /धन्यवाद/],
    ["Malipur par RO lagwaya jaye", /पेयजल/],
    ["टांडा बस्ती लाइन को जोड़ने की मांग है", /टांडा–बस्ती/],
    ["coach indicator kaam nhi kar raha", /कोच इंडिकेटर/],
    ["12345 ka halt chahiye", /ठहराव/],
    ["Akbarpur lift band h", /लिफ्ट/],
  ]) {
    const body = batchSuggestion(candidate(input));
    assert.match(body, expected);
    assert.doesNotMatch(body, /12345|मंज़ूरी मिल गई|कल से/);
    assert.ok(!privateReply(body));
  }
  assert.equal(batchSuggestion(candidate("PNR 9876543210")), "");
});
test("duplicate wording is advisory and includes only Facebook replies", () => {
  const item = { kind: "Reply", platform: "Facebook", body: "आभार!" };
  const warnings = replyWarnings(
    ["Thank you!", "thank   you", "आभार।", "धन्यवाद", ""],
    [
      item,
      { ...item, body: "धन्यवाद", kind: "Post" },
      { ...item, body: "धन्यवाद", platform: "X" },
    ],
  );
  assert.match(warnings[0], /reply 2/);
  assert.match(warnings[1], /reply 1/);
  assert.match(warnings[2], /Hub/);
  assert.deepEqual(warnings.slice(3), ["", ""]);
});
test("private details cannot be included in a batch reply", () => {
  for (const text of [
    "९८७६५ ४३२१०",
    "a@example.com",
    "PNR",
    "पीएनआर",
    "987-654-3210",
  ])
    assert.ok(privateReply(text));
  assert.ok(!privateReply("कृपया ट्रेन 12591 की दिशा बताएं।"));
});

test("station mentions in a comment override its parent without changing post labels", () => {
  const { desk, data, rows } = setup();
  desk.directory = [...directory, {station:"Akbarpur Junction", name:"Akbarpur Junction", hindi:"अकबरपुर जंक्शन"}];
  data.tags["88_2"].stations = ["Tanda"];
  const c = {...comments[2], text:"अकबर पुर जंक्शन से बसखारी आजमगढ़ का सर्वे हुआ थ"};
  data.threads["88_2"].comments = [c];
  assert.deepEqual(rows()[0].keys, ["Akbarpur Junction"]);
  assert.equal(rows()[0].changed, true);
  assert.deepEqual(data.tags["88_2"].stations, ["Tanda"]);
  c.text = "Akbarpur to Malipur";
  assert.equal(rows()[0].keys.length, 2);
  c.text = "Bahut jaruri hai train";
  assert.deepEqual(rows()[0].keys, ["Tanda"]);
  assert.match(batchSuggestion(rows()[0]), /ट्रेन.*समर्थन/);
});

test("own comments stay out of all inbox rows and batch selection", () => {
  const {data, rows} = setup();
  for (const own of ["Page", "Profile", "Manual"]) {
    const self = {...comments[2], own, replyCheck: {found:false, complete:true, checked:new Date().toISOString()}};
    data.threads["88_2"].comments = [self];
    assert.equal(rows().length, 2);
    assert.equal(responseStats(rows()).pending, 2);
    assert.equal(batchEligible(self, Date.now()), false);
    assert.ok(rows().every(r => !r.unread));
  }
});

test("the bulk draft thanks a reader for supporting a restoration demand and respects manual labels", () => {
  const { data, rows } = setup();
  data.posts = data.posts.map((p) => ({
    ...p, text: "🚆 टांडा रेलवे स्टेशन पर यात्री ट्रेन सेवा बहाल की जाए!",
  }));
  data.threads["88_2"].comments = [{ ...comments[2], text: "Haa bilkul" }];
  data.tags["88_2"].stations = ["Tanda"];
  const row = rows().find((r) => r.post.id === "88_2");
  assert.deepEqual(row.keys, ["Tanda"]);
  assert.match(batchSuggestion(row), /बहाली की मांग का समर्थन/);
  assert.doesNotMatch(batchSuggestion(row), /स्टेशन|मार्ग/);
});

test("the ID filters distinguish missing and legacy IDs without claiming identity", () => {
  const { data, rows } = setup();
  data.threads["88_1"].comments = [
    { ...comments[0], authorUnknown: false },
    { ...comments[1], authorUnknown: true },
  ];
  const group = (view) => rows().filter((r) => authorMatches(r, view));
  assert.equal(group("All authors").length, 4);
  assert.equal(group("ID available").length, 1);
  assert.equal(group("ID missing").length, 3);
  assert.equal(group("Checked by me").length, 0);
  const r = group("ID available")[0];
  r.review = { checked: true };
  for (const own of ["Page", "Profile", "Manual"]) {
    const hidden = { ...r, comment: { ...r.comment, own } };
    for (const view of authorViews) assert.equal(authorMatches(hidden, view), false);
  }
});

test("personal checks use the server snapshot and never transfer across posts", () => {
  const { data, rows } = setup();
  const thread = data.threads["88_1"];
  data.reviews = { "88_1:0": { checked: true, version: 1, history: [{ action: "Checked" }] } };
  const active = () => rows().filter((r) => authorMatches(r, "Checked by me"));
  assert.equal(active().length, 1);
  data.threads["88_2"].comments = [{ ...comments[0] }];
  thread.synced = "2026-12-30T19:05:00Z";
  thread.comments[0] = { ...comments[0], assignmentVersion: 1 };
  assert.equal(active().length, 1);
  data.reviews["88_1:0"] = { checked: false, version: 2, history: [{ action: "Changed" }] };
  assert.equal(active().length, 0);
  assert.equal(rows().filter((r) => authorMatches(r, "Recheck author")).length, 1);
  assert.ok(rows().every((r) => authorMatches(r, "Unchecked")));
  data.reviews["88_1:0"].history[0].action = "Undone";
  assert.ok(!rows().some((r) => authorMatches(r, "Recheck author")));
  data.reviews = {};
  assert.equal(active().length, 0);
});

test("checked-only rows scope reply preparation, Page checks and metrics independently of read status", () => {
  const { data, rows } = setup();
  const now = Date.parse("2026-12-31T07:00:00Z");
  data.threads["88_1"].comments = comments.slice(0, 2).map((comment) => ({
    ...comment, authorUnknown: true,
    replyCheck: { complete: true, found: false, checked: new Date(now).toISOString() },
  }));
  const all = rows();
  const r = all.find((row) => row.comment.id === "0");
  r.review = { checked: true };
  const checked = all.filter((row) => authorMatches(row, "Checked by me"));
  assert.deepEqual(batchSelection(checked, [], now), [r.key]);
  assert.deepEqual(replyBatches(checked, "all", now)[0].commentIds, [r.comment.id]);
  assert.equal(responseStats(checked).pending, 1);
  assert.equal(rows().length, 4);
  assert.equal(data.seen, 2);
  assert.equal(authorMatches(rows().find((row) => row.key === r.key), "Checked by me"), false);
});

test("local flags separate abuse, links and repeated promotions from criticism and agreement", () => {
  const { data, rows } = setup();
  data.threads["88_1"].comments = [
    "सब झूठ है", "Haa bilkul", "चूतिया", "Gandu!", "https://bit.ly/example",
    "Earn daily", "earn daily", "Haa bilkul", "https://indianrailways.gov.in/",
  ].map((text, i) => ({ ...comments[0], text, id: String(i) }));
  data.threads["88_2"].comments = [];
  const list = rows();
  assert.deepEqual(list.filter(r => matches(r, "Needs review")).map(r => r.reason),
    ["abuse", "abuse", "link", "repeat", "repeat"]);
  for (const text of ["पी एन आर", "०००००-०००००", "user @ example.invalid", "P.N.R", "00000\u200b00000"])
    assert.equal(privateReply(text), true);
});

test("ignored comments have a separate queue and never affect badges, metrics or reply preparation", () => {
  const { data, rows } = setup();
  const now = Date.now();
  data.threads["88_2"].comments[0] = {
    ...comments[2], moderation: { action: "Ignore" },
    replyCheck: { found: false, complete: true, checked: new Date(now).toISOString() },
  };
  const list = rows(), row = list.find(r => r.comment.id === "2");
  assert.equal(matches(row, "Ignored"), true);
  for (const filter of ["All", "Pending", "Replied", "New", "Questions", "Needs review"])
    assert.equal(matches(row, filter), false);
  assert.equal(row.unread, false);
  assert.equal(responseStats(list).pending, 3);
  assert.equal(batchEligible(row.comment, now), false);
  assert.equal(batchSuggestion(row), "");
  assert.deepEqual(replyBatches([row], "all", now), []);
});
