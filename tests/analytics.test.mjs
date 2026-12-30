import test from "node:test";
import assert from "node:assert/strict";
import {
  performance,
  exportCSV,
  measure,
  summarize,
  growth,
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
    8,
  );
  assert.equal(info.summary.count, 7);
  assert.equal(build(posts, items, 7, "Malipur").rows.length, 3);
  assert.equal(build(posts, items, 7, "").rows.length, 1);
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

test("a chord route has three station filters, one post, one CSV row and no unrelated station", () => {
  const directory = [
    ...stations,
    { station: "Katehari", name: "Katehari", hindi: "कटेहरी" },
    { station: "Surapur", name: "Surapur", hindi: "सूरापुर" },
  ];
  for (const route of [
    "टांडा–अकबरपुर–कटेहरी प्रस्तावित कॉर्ड रेल लाइन",
    "Taanda - Akbar pur - Katehri chord line",
  ]) {
    const snapshot = {
      asOf,
      posts: [
        post(1, route + "। टांडा और सुरापुर में यात्री रेल सेवा बहाल की जाए।", {
          reactions: 313,
          comments: 16,
          shares: 30,
        }),
      ],
      week: {},
    };
    const report = (filter) =>
      performance(snapshot, "11", [], directory, 7, filter, "engagement");
    const data = report("*");
    assert.deepEqual(data.rows[0].keys, [
      "Tanda",
      "Akbarpur Junction",
      "Katehari",
    ]);
    assert.equal(data.summary.engagement, 359);
    assert.equal(data.byDay.at(-1).count, 1);
    assert.equal(data.content[0].name, "Chord line");
    assert.equal(data.content[0].average, 359);
    assert.equal(report("Surapur").rows.length, 0);
    for (const key of data.rows[0].keys)
      assert.equal(report(key).summary.engagement, 359);
    assert.equal(
      exportCSV(snapshot, "11", data, "week").trim().split("\r\n").length,
      2,
    );
  }
});
test("manual labels override links, follow directory renames, filter projects and keep internal notes out of CSV", () => {
  const report = {
    asOf,
    week: {},
    posts: [post(1), post(2)],
    tags: {
      "11_1": { stations: ["Malipur"], project: "id" },
      "11_2": { stations: [], project: null },
    },
  };
  const topic = {
    kind: "Project",
    title: "Old",
    topic: "id",
    revision: 1,
    notes: "PRIVATE",
  };
  const data = performance(
    report,
    "11",
    [
      {
        kind: "Post",
        platform: "Facebook",
        state: "Shared",
        station: "Tanda",
        facebook_post_id: "11_1",
      },
    ],
    stations,
    7,
    "Malipur",
    "views",
    [{ ...topic, revision: 2, title: "=Latest" }, topic],
    "id",
  );
  assert.equal(data.summary.count, 1);
  assert.equal(data.rows[0].basis, "Manual");
  assert.equal(data.rows[0].station, "New Malipur");
  assert.equal(data.railways[0].name, "=Latest");
  assert.equal(
    performance(report, "11", [], stations, 7, "", "engagement").rows[0].id,
    "11_2",
  );
  const csv = exportCSV(report, "11", data, "week");
  assert.match(csv, /'=Latest/);
  assert.doesNotMatch(csv, /PRIVATE|Old/);
});
test("previous post cohorts and archive use the same filters and IST boundary, without filling follower gaps", () => {
  const ago = (n) => new Date(Date.parse(asOf) - n * 86400000).toISOString();
  const report = {
    asOf,
    more: true,
    posts: [
      post(1),
      post(2, "Tanda", { published: ago(7) }),
      post(3, "Tanda", { published: ago(13) }),
      post(4, "Tanda", { published: ago(14) }),
      post(5, "Tanda", { published: ago(42) }),
      post(6, "Malipur", { published: ago(9) }),
    ],
    history: [
      { day: "2026-12-22", followers: 50 },
      { day: "2026-12-24", followers: 12 },
      { day: "2026-12-30", followers: 10 },
    ],
  };
  const data = performance(
    report,
    "11",
    [],
    stations,
    7,
    "Tanda",
    "engagement",
  );
  assert.equal(data.summary.count, 1);
  assert.equal(data.previous.count, 2);
  assert.equal(data.previous.engagement, 10);
  assert.equal(data.limitedComparison, false);
  assert.equal(
    performance(report, "11", [], stations, 28, "*", "engagement")
      .limitedComparison,
    true,
  );
  assert.equal(
    performance(
      report,
      "11",
      [],
      stations,
      7,
      "Tanda",
      "engagement",
      [],
      "*",
      true,
    ).summary.count,
    5,
  );
  assert.equal(growth(report, 7).change, -2);
  assert.equal(growth(report, 7).points.length, 2);
  assert.equal(growth({ asOf, followers: 12 }, 7).change, null);
});
