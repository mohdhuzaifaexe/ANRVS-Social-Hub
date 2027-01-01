import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { indiaDay } from "../lib/calendar.ts";
const hook = registerHooks({
  resolve(name, context, next) {
    return next(
      context.parentURL?.endsWith("/lib/today.ts") && /^\.\/[a-z-]+$/.test(name)
        ? name + ".ts"
        : name,
      context,
    );
  },
});
const { todayBoard, railwayQueues } = await import("../lib/today.ts");
hook.deregister();
const tanda = { station: "Tanda", name: "Tanda", hindi: "टांडा", code: "TD" };
const other = { station: "Malipur", name: "Malipur", hindi: "मालीपुर", code: "ML" };
const now = "2027-01-01";
const updated = "2026-12-30T15:30:00Z";
const record = {
  topic: "a",
  title: "Passenger service to Tanda",
  kind: "Demand",
  status: "Proposed",
  station: "Tanda",
  author: 1,
  actor: 2,
  updated,
  revision: 1,
  follow_up: "2026-12-31",
  notes: "SECRET",
};
const reviewed = {
  ...record,
  evidence: "RTI reply",
  document_date: "2026-12-31",
  source_checked: true,
  reference: "public",
  proof: {
    issuer: "Division",
    page_ref: "1",
    excerpt: "SECRET",
    reviewer: 3,
    reviewed_at: "2027-01-01T00:00:00Z",
    claim_type: "Railway response",
  },
};
const post = {
  id: "11_7",
  text: "Public notice",
  published: updated,
  link: "https://example.org/notice",
};
const item = {
  id: 2,
  station: "Tanda",
  platform: "Facebook",
  kind: "Post",
  title: record.title,
  body: "टांडा से यात्री ट्रेन की बहाली",
  author: 1,
  updated,
  state: "Shared",
};
function build({
  log = [],
  directory = [tanda],
  items = [],
  feed = null,
  analytics = null,
  day = now,
} = {}) {
  return todayBoard(
    {
      me: { id: 9, role: "Viewer" },
      directory,
      items,
      members: [],
      facebook: { page_id: "11" },
      log,
    },
    feed,
    analytics,
    day,
  );
}
const comment = { id: "9", text: "promo code SECRET", created: updated };
function inbox(comments) {
  return {
    posts: [post],
    tags: { [post.id]: { stations: ["Tanda", "Malipur"] } },
    threads: { [post.id]: { synced: updated, comments } },
  };
}
test("Today rolls over at IST midnight on New Year and shows only current open reminders", () => {
  const time = Date.parse("2026-12-31T18:30:00Z");
  const log = [
    { ...record, revision: 2, station: "Malipur" },
    record,
    { ...record, topic: "x", status: "Closed" },
    { ...record, topic: "y", tracker: { operation: "Archive" } },
    { ...record, topic: "z", follow_up: "2027-01-02" },
  ];
  const before = build({ log, day: indiaDay(time - 1) });
  const after = build({ log, day: indiaDay(time) });
  assert.equal(before.follow.length, 1);
  assert.match(before.follow[0].why, /Due today/);
  assert.match(after.follow[0].why, /Overdue since 31 Dec 2026/);
  assert.deepEqual(after.follow[0].target, { kind: "station", station: "Malipur", topic: "a" });
});
test("an issue with correction, deadline and response appears once and never supplies private notes", () => {
  const e = {
    ...reviewed,
    proof: {
      ...reviewed.proof,
      original_post: "https://example.org/1",
      correction_url: "https://example.org/2",
    },
  };
  const w = build({ log: [e, e] });
  assert.equal(w.urgent.length, 1);
  assert.equal(w.follow.length, 0);
  assert.match(w.urgent[0].why, /Correction linked.*Overdue.*response reviewed/);
  assert.doesNotMatch(JSON.stringify(w.urgent), /SECRET|https/);
});
test("overdue dates come first and unverified responses require a source check", () => {
  const w = build({
    log: [
      { ...reviewed, topic: "b", follow_up: null, source_checked: false },
      { ...record, topic: "d", follow_up: now },
      reviewed,
    ],
  });
  assert.deepEqual(
    w.follow.map((t) => t.target.topic),
    ["a", "d", "b"],
  );
  assert.match(w.follow[2].why, /Check response source/);
});
test("one multi-station flag links to the exact thread, with no raw text, hidden or ignored rows", () => {
  const feed = inbox([
    comment,
    comment,
    { ...comment, id: "10", own: "Manual" },
    { ...comment, id: "11", hidden: true },
    { ...comment, id: "12", moderation: { action: "Ignore" } },
    { ...comment, id: "13", moderation: { action: "Allow" } },
  ]);
  const w = build({ directory: [tanda, other], feed });
  assert.equal(w.urgent.length, 1);
  assert.equal(w.urgent[0].title, "Tanda · Malipur");
  assert.equal(w.urgent[0].target.key, "11:11_7:9");
  assert.doesNotMatch(JSON.stringify(w.urgent), /SECRET/);
  assert.deepEqual(
    w.questions.map((q) => q.count),
    [1, 1],
  );
});
test("review order excludes paused, hidden and missing comment targets", () => {
  const r = { ...item, state: "In review" };
  const linked = { ...r, id: 5, kind: "Reply", facebook_comment: "11:11_7:9" };
  const items = [
    r,
    { ...r, id: 3, updated: "2026-12-24T00:00:00Z" },
    { ...r, id: 4, comment_blocked: true },
    linked,
    item,
  ];
  assert.deepEqual(
    build({ items }).reviews.map((t) => t.target.item.id),
    [3, 2],
  );
  assert.equal(build({ items, feed: inbox([{ ...comment, hidden: true }]) }).reviews.length, 2);
  assert.equal(build({ items, feed: inbox([comment]) }).reviews.length, 3);
});
test("a seven-date cooldown spans platforms, year end and matching Hindi wording", () => {
  const recent = {
    ...item,
    title: "Something else",
    platform: "X",
    updated: "2026-12-25T18:30:00Z",
  };
  assert.equal(build({ items: [recent] }).questions.length, 0);
  assert.equal(
    build({ items: [{ ...recent, updated: "2026-12-25T18:29:59Z" }] }).questions.length,
    1,
  );
  assert.equal(
    build({ items: [{ ...recent, state: "Draft", updated: "2026-10-05T10:00:00Z" }] }).questions
      .length,
    0,
  );
});
test("only a newer independently reviewed matching document can lift the cooldown", () => {
  for (const e of [
    { ...reviewed, station: "Malipur" },
    { ...reviewed, title: "Freight yard" },
    { ...reviewed, document_date: "2026-12-30" },
    { ...reviewed, source_checked: false },
    { ...reviewed, proof: { ...reviewed.proof, claim_type: "Survey" } },
    { ...reviewed, proof: { ...reviewed.proof, reviewer: 1 } },
  ]) {
    assert.equal(build({ items: [item], log: [e] }).questions.length, 0);
  }
  const q = build({ items: [item], log: [reviewed] }).questions[0];
  assert.equal(q.proof.topic, "a");
  assert.doesNotMatch(q.draft.body, /SECRET|2026|2027/);
});
test("prefer less covered stations and count a Hub post and its two cached copies once", () => {
  const feed = inbox([]);
  const q = build({
    directory: [tanda, other],
    items: [{ ...item, body: "Update", title: "News", facebook_post_id: post.id }],
    feed: { ...feed, tags: null },
    analytics: { posts: [post], tags: { [post.id]: { stations: ["Tanda"] } } },
  }).questions;
  assert.deepEqual(
    q.map((x) => [x.station.station, x.count]),
    [
      ["Malipur", 0],
      ["Tanda", 1],
    ],
  );
  assert.deepEqual(build({ directory: [] }), {
    urgent: [],
    follow: [],
    reviews: [],
    questions: [],
  });
});
test("a matching issue cannot borrow a review dated before the document or expose its contents", () => {
  const stale = { ...reviewed, proof: { ...reviewed.proof, reviewed_at: updated } };
  assert.equal(build({ items: [item], log: [stale] }).questions.length, 0);
  assert.doesNotMatch(
    JSON.stringify(build({ items: [item], log: [reviewed] }).questions),
    /SECRET/,
  );
});
test("an unrelated freight record never reopens a question about passenger services", () => {
  const title = "Freight terminal";
  assert.equal(
    build({ items: [{ ...item, title }], log: [{ ...reviewed, title }] }).questions.length,
    0,
  );
});

test("railway groups use the latest revision and keep only the import ID after edits", () => {
  const imported = { ...record, tracker: { id: "0017", operation: "Import", url: "SECRET" } };
  const changed = { ...record, revision: 2, title: "New title", follow_up: "2027-01-08" };
  const log = [
    changed,
    imported,
    { ...record, topic: "b", follow_up: now },
    { ...record, topic: "c", follow_up: "2027-01-09" },
    { ...record, topic: "d", station: "Malipur" },
    { ...record, topic: "e", status: "Resolved" },
  ];
  const today = railwayQueues(log, now, "Tanda");
  assert.deepEqual(
    today["Due now"].map((r) => r.topic),
    ["b"],
  );
  assert.deepEqual(
    today["Next 7 days"].map((r) => r.topic),
    ["a"],
  );
  assert.equal(today["From Tracker"].length, 1);
  assert.equal(today["From Tracker"][0].external, "0017");
  assert.equal(today["From Tracker"][0].title, "New title");
  assert.doesNotMatch(JSON.stringify(today), /SECRET/);
  assert.equal(railwayQueues(log, now, "")["Due now"].length, 2);
  const archive = { ...imported, revision: 3, tracker: { id: "0017", operation: "Archive" } };
  assert.equal(railwayQueues([...log, archive], now, "")["From Tracker"].length, 0);
});
test("the railway review count follows the current evidence, independent of reminders", () => {
  const pending = {
    ...reviewed,
    revision: 2,
    follow_up: null,
    proof: { ...reviewed.proof, reviewer: null },
  };
  const result = railwayQueues([pending, reviewed], now, "");
  assert.equal(result["Awaiting review"].length, 1);
  assert.equal(result["Due now"].length, 0);
  assert.equal(railwayQueues([reviewed], now, "")["Awaiting review"].length, 0);
});
