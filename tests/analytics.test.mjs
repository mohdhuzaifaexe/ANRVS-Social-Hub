import test from "node:test";
import assert from "node:assert/strict";
import {
  performance,
  exportCSV,
  measure,
  summarize,
} from "../lib/analytics.ts";
const stations = [
  { station: "Tanda", name: "Tanda", hindi: "टांडा" },
  {
    station: "Akbarpur Junction",
    name: "Akbarpur Junction",
    hindi: "अकबरपुर जंक्शन",
  },
  { station: "Malipur", name: "New Malipur", hindi: "मालीपुर" },
];
const asOf = "2026-12-29T18:30:00.000Z";
function post(id, text = "टांडा", more = {}) {
  return {
    id: "11_" + id,
    published: asOf,
    text,
    link: "https://www.facebook.com/11/posts/" + id,
    reactions: 4,
    comments: 1,
    shares: 0,
    views: null,
    unique: null,
    ...more,
  };
}
function build(posts, items = [], days = 7, filter = "*", sort = "engagement") {
  return performance(
    { asOf, posts },
    "11",
    items,
    stations,
    days,
    filter,
    sort,
  );
}
test("7 and 28 day post windows end on the snapshot day and include IST midnight", () => {
  const dates = [
    "2026-12-02T18:29:59Z",
    "2026-12-02T18:30:00Z",
    "2026-12-23T18:29:59Z",
    "2026-12-23T18:30:00Z",
    asOf,
    "2026-12-29T18:30:01Z",
  ];
  const posts = dates.map((published, i) => post(i, "", { published }));
  const week = build(posts);
  assert.equal(week.from, "2026-12-24");
  assert.equal(week.to, "2026-12-30");
  assert.deepEqual(
    week.rows.map((p) => p.id),
    ["11_4", "11_3"],
  );
  assert.equal(week.byDay.length, 7);
  assert.equal(week.byDay[0].count, 1);
  assert.equal(week.byDay[3].count, 0);
  const month = build(posts, [], 28);
  assert.equal(month.rows.length, 4);
  assert.equal(month.byDay.length, 28);
});
test("Hub post IDs take precedence over links and captions, with no foreign or ambiguous credit", () => {
  const item = {
    kind: "Post",
    platform: "Facebook",
    state: "Shared",
    station: "Malipur",
    facebook_post_id: "11_1",
  };
  const posts = [
    post(1),
    post(2, "टांडा–अकबरपुर"),
    post(3, "AKBARPUR!"),
    post(4, "https://example.org/Tanda Tandal"),
    post(5, "#टांडा"),
    post(6, "मालीपुर"),
    post(7, "Tanda"),
  ];
  const items = [
    item,
    { ...item, facebook_post_id: "33_2" },
    { ...item, facebook_post_id: "11_3", state: "Draft" },
    { ...item, facebook_post_id: "11_4", kind: "Reply" },
    { ...item, facebook_post_id: null, permalink: posts[6].link },
  ];
  const info = build(posts, items);
  assert.deepEqual(
    info.rows.map((r) => r.basis),
    [
      "Hub",
      "Multiple stations",
      "Caption",
      "No match",
      "Caption",
      "Caption",
      "Hub",
    ],
  );
  assert.equal(info.rows[0].station, "New Malipur");
  assert.equal(
    info.groups.reduce((n, g) => n + g.count, 0),
    7,
  );
  assert.equal(build(posts, items, 7, "Malipur").rows.length, 3);
  assert.equal(build(posts, items, 7, "").rows.length, 2);
  assert.equal(
    build([posts[0]], [item, { ...item, station: "Tanda" }]).rows[0].basis,
    "Conflicting links",
  );
});
test("unknown counts stay missing, explicit zeros survive and only known counts contribute", () => {
  const unknown = post(1, "", {
    reactions: null,
    comments: null,
    shares: null,
  });
  const zero = post(2, "", { reactions: 0, comments: 0, shares: 0, views: 0 });
  const partial = post(3, "", { reactions: 20, shares: null, views: 82 });
  assert.deepEqual(measure(unknown), { engagement: null, partial: true });
  assert.equal(summarize([unknown]).comments, null);
  assert.equal(summarize([zero]).engagement, 0);
  assert.equal(summarize([unknown, partial, zero]).engagement, 21);
  assert.deepEqual(
    build([unknown, zero, partial], [], 7, "*", "views").rows.map(
      (r) => r.views,
    ),
    [82, 0, null],
  );
  assert.equal(build([]).summary.engagement, null);
});
test("CSV exports only the selection, quotes Hindi, preserves string IDs and neutralizes formulas", () => {
  for (const prefix of ["=", " +", "\t-", "\n@", "\ufeff＝"]) {
    const posts = [
      post("9876543210987654321", prefix + 'टांडा "यात्री", 1'),
      post(2, "मालीपुर hidden"),
    ];
    const data = build(posts, [], 7, "Tanda");
    const csv = exportCSV(
      { asOf, week: { views: null, unique: null }, followers: 0 },
      "11",
      data,
      "week",
    );
    assert.ok(csv.startsWith("\ufeff"));
    assert.match(csv, /Post 11_9876543210987654321/);
    assert.ok(csv.includes("\"'"));
    assert.ok(csv.includes('टांडा ""यात्री"", 1'));
    assert.equal(csv.split("\r\n").length, 3);
    assert.doesNotMatch(csv, /hidden|undefined|null/);
  }
});
