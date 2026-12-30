import test from "node:test";
import assert from "node:assert/strict";
import { random, hashPassword, matches } from "../lib/password.mjs";
import {
  idea,
  suggest,
  stations,
  changeStation,
  topicDraft,
  estimateX,
  isBuiltInStation,
  canReopenFacebookReply,
} from "../lib/desk.ts";

test("six distinct station ideas and editable platform variants", () => {
  assert.equal(stations.length, 6);
  for (let i = 0; i < stations.length; i++) {
    assert.equal(idea(i, "X").station, stations[i]);
    assert.notEqual(idea(i, "Instagram").body, idea(i, "Facebook").body);
  }
});
test("questions take precedence over thanks and do not invent dates", () => {
  const text = suggest("धन्यवाद, ट्रेन कब शुरू होगी?");
  assert.match(text, /आधिकारिक/);
  assert.doesNotMatch(text, /\d/);
  assert.match(suggest("पानी की समस्या"), /निजी/);
  assert.match(suggest("समर्थन"), /धन्यवाद/);
});
test("password comparison", async () => {
  const password = random();
  const stored = await hashPassword(password);
  assert.equal(await matches(password, stored), true);
  assert.equal(await matches("wrong", stored), false);
});

test("Akbarpur is a station name, not a question about a date", () => {
  assert.match(suggest("अकबरपुर स्टेशन पर पानी की समस्या है"), /प्लेटफॉर्म/);
  assert.match(suggest("अकबरपुर स्टेशन पर ट्रेन कब आएगी?"), /आधिकारिक/);
  assert.match(suggest("अकबरपुर से ट्रेन कबतक आएगी?"), /आधिकारिक/);
  assert.match(suggest("Akbarpur update: water problem"), /प्लेटफॉर्म/);
});
test("changing stations updates unedited templates on all platforms", () => {
  for (const platform of ["Facebook", "Instagram", "X"]) {
    const example = idea(0, platform);
    for (const [index, name] of stations.entries()) {
      assert.deepEqual(changeStation(example, name), idea(index, platform));
    }
  }
});
test("changing a custom draft or reply requires confirmation", () => {
  const example = idea(0, "Facebook");
  for (const edit of [
    { body: "Custom post" },
    { title: "My title" },
    { source: "https://example.org" },
    { category: "Official update" },
    { kind: "Reply", incoming: "Please advise" },
  ]) {
    assert.equal(changeStation({ ...example, ...edit }, "Malipur"), null);
  }
  const blank = { ...example, title: "", body: "" };
  assert.equal(changeStation(blank, "Malipur").station, "Malipur");
});

test("directory uses stable keys, not sorted positions or mutable display names", () => {
  const rows = [
    { station: "custom", name: "New Road", hindi: "नया रोड", code: "NEW" },
    { station: "Tanda", name: "Tanda Town", hindi: "टांडा नगर", code: "TD" },
  ];
  for (const p of ["Facebook", "Instagram", "X"]) {
    const custom = idea(0, p, rows);
    const tanda = idea(1, p, rows);
    assert.equal(custom.category, "Question");
    assert.match(custom.body, /नया रोड/);
    assert.equal(tanda.category, "Demand");
    assert.equal(tanda.station, "Tanda");
    assert.match(tanda.body, /टांडा नगर/);
    assert.deepEqual(changeStation(tanda, "custom", rows), custom);
    assert.deepEqual(changeStation(custom, "Tanda", rows), tanda);
    assert.equal(
      changeStation({ ...custom, body: "my words" }, "Tanda", rows),
      null,
    );
  }
});
test("record suggestion asks for feedback without copying private notes or approval status", () => {
  const d = topicDraft(
    { station: "TD-key", hindi: "टांडा" },
    {
      title: "यात्री सुविधा",
      kind: "Project",
      notes: "private",
      status: "Sanctioned",
      reference: "Private ID",
      source: "https://example.org/doc",
    },
  );
  assert.equal(d.source, "https://example.org/doc");
  assert.equal(d.category, "Question");
  assert.equal(d.station, "TD-key");
  assert.match(d.body, /टांडा/);
  assert.doesNotMatch(JSON.stringify(d), /private|sanctioned/i);
});

test("station deletion protection follows the permanent key, not the display label", () => {
  assert.equal(isBuiltInStation("Tanda"), true);
  assert.equal(isBuiltInStation("Akbarpur Junction"), true);
  assert.equal(isBuiltInStation("custom-station-key"), false);
});

import {
  indiaDay,
  moveMonth,
  datesFor,
  reminder,
  canPlan,
} from "../lib/calendar.ts";

test("IST midnight, leap days and Monday-based calendar boundaries", () => {
  assert.equal(indiaDay(Date.parse("2026-12-31T18:30:00Z")), "2027-01-01");
  assert.equal(moveMonth("2028-01-31", 1), "2028-02-29");
  assert.equal(moveMonth("2027-01-31", -1), "2026-12-31");
  const week = datesFor("2027-01-01", true);
  assert.equal(week[0], "2026-12-28");
  assert.equal(week[6], "2027-01-03");
  const month = datesFor("2026-11-28", false);
  assert.equal(month.length, 42);
  assert.equal(month[0], "2026-10-26");
  assert.equal(month[41], "2026-12-06");
});
test("reminders switch at the IST due time and stop when shared", () => {
  const i = { due: "2027-01-01T00:01", state: "Approved" };
  const now = Date.parse("2026-12-31T18:31:00Z");
  assert.equal(reminder(i, now - 86400001), "");
  assert.equal(reminder(i, now - 86400000), "Next 24h");
  assert.equal(reminder(i, now + 1), "Overdue");
  assert.equal(reminder({ ...i, state: "Shared" }, now + 1), "");
  assert.equal(reminder({ ...i, due: null }, now), "");
});
test("planning respects content type, author and team roles", () => {
  const i = { kind: "Post", state: "Draft", author: 2, assignee: null };
  const creator = { id: 2, role: "Creator" };
  assert.ok(canPlan(creator, i));
  assert.ok(!canPlan(creator, { ...i, assignee: 3 }));
  assert.ok(!canPlan({ ...creator, role: "Viewer" }, i));
  assert.ok(canPlan({ role: "Reviewer", id: 9 }, i));
  assert.ok(!canPlan({ role: "Admin" }, { ...i, kind: "Reply" }));
  assert.ok(!canPlan({ role: "Admin" }, { ...i, state: "Shared" }));
});

test("a template with images is protected when changing stations", () => {
  const draft = { ...idea(0, "Facebook"), images: [7, 8] };
  assert.equal(changeStation(draft, "Malipur"), null);
  assert.deepEqual(changeStation(draft, "Tanda")?.images, [7, 8]);
});

test("standard X estimate covers Hindi, composed text, links and grouped emoji", () => {
  assert.equal(estimateX("टांडा"), 5);
  assert.equal(estimateX("e\u0301"), 1);
  assert.equal(estimateX("🚆👨‍👩‍👧‍👦"), 4);
  assert.equal(estimateX("A https://example.org/a/long/source/path"), 25);
});

test("only the writer can withdraw approval on an unsent linked Facebook reply", () => {
  const item = {
    kind: "Reply",
    platform: "Facebook",
    state: "Approved",
    author: 7,
    facebook_comment: "3:3_1:1_2",
  };
  const author = { id: 7, role: "Creator" };
  assert.ok(canReopenFacebookReply(item, author));
  assert.ok(canReopenFacebookReply({ ...item, facebook_delivery: "Rejected" }, author));
  assert.equal(canReopenFacebookReply(item, { id: 7, role: "Viewer" }), false);
  assert.equal(canReopenFacebookReply(item, { id: 9, role: "Admin" }), false);
  for (const change of [
    { state: "Shared" }, { state: "In review" }, { state: "Draft" },
    { facebook_delivery: "Unconfirmed" }, { facebook_delivery: "Sent" },
    { permalink: "https://facebook.com/test" }, { facebook_reply_id: "1_3" },
    { facebook_comment: null }, { kind: "Post" }, { platform: "X" },
  ]) assert.equal(canReopenFacebookReply({ ...item, ...change }, author), false);
});
