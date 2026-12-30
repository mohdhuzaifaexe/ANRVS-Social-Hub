import test from "node:test";
import assert from "node:assert/strict";
import { strategy, theme, followUp } from "../lib/strategy.ts";
import { performance } from "../lib/analytics.ts";

const today = "2026-12-30";
const asOf = "2026-12-30T10:00:00Z";
const stations = [
  ["Tanda", "टांडा"],
  ["Akbarpur Junction", "अकबरपुर जंक्शन"],
  ["Katehari", "कटेहरी"],
  ["Malipur", "मालीपुर"],
  ["Surapur", "सूरापुर"],
  ["Jafarganj", "जाफरगंज"],
].map(([name, hindi]) => ({ station: name, hindi, name }));
const post = (
  id,
  text,
  reactions = 30,
  published = "2026-12-25T09:30:00Z",
) => ({
  id: "11_" + id,
  text,
  published,
  reactions,
  shares: 1,
  comments: 2,
  link: "https://www.facebook.com/11/posts/" + id,
  views: null,
  unique: null,
});
const planned = (station, due) => ({
  kind: "Post",
  platform: "Facebook",
  state: "Approved",
  due,
  station,
  body: "sample",
});
function run(posts, items = [], directory = stations, day = today) {
  const rows = performance(
    { asOf, posts },
    "11",
    items,
    directory,
    28,
    "*",
    "engagement",
    [],
    "*",
    true,
  ).rows;
  return strategy(rows, directory, items, asOf, day);
}
test("seven IST dates cross New Year, respect existing Facebook plans and keep distinct Hindi drafts", () => {
  const item = planned("Tanda", "2027-01-01T00:00");
  const ignore = planned("Malipur", "2027-01-02T23:59");
  const plan = run(
    [],
    [
      item,
      { ...ignore, platform: "X" },
      { ...ignore, state: "Shared" },
      { ...ignore, kind: "Reply" },
    ],
  ).weekPlan;
  assert.equal(plan.length, 7);
  assert.equal(plan[0].day, "2026-12-31");
  assert.equal(plan[6].day, "2027-01-06");
  assert.deepEqual(plan[1].booked, [item]);
  assert.equal(plan[1].draft, undefined);
  const drafts = plan.flatMap((d) => (d.draft ? [d.draft] : []));
  assert.equal(drafts.length, 6);
  assert.equal(new Set(drafts.map((d) => d.body)).size, 6);
  for (const d of drafts) {
    assert.equal(d.platform, "Facebook");
    assert.equal(d.category, "Question");
    assert.match(d.body, /[ऀ-ॿ]/u);
    assert.equal(d.source, "");
    assert.equal(d.due, undefined);
  }
});
test("a planned station and open draft have lower priority, no station is lost to date boundaries", () => {
  const result = run(
    [
      post(1, "टांडा–अकबरपुर–कटेहरी कॉर्ड रेल लाइन"),
      post(2, "मालीपुर", 1, "2026-12-02T18:30:00Z"),
    ],
    [planned("Jafarganj", "2026-12-31T18:00")],
  );
  assert.equal(result.coverage[0].station.station, "Surapur");
  assert.equal(
    result.coverage.find((r) => r.station.station === "Malipur").count,
    1,
  );
  assert.equal(result.coverage.filter((r) => r.count === 1).length, 4);
  assert.equal(result.coverage.at(-1).station.station, "Jafarganj");
  assert.equal(result.weekPlan[1].draft.station, "Surapur");
  assert.equal(
    run([], [planned("Tanda", null)]).coverage.at(-1).station.station,
    "Tanda",
  );
});
test("time patterns use IST, count a multi-station post once, ignore partial counts and first-day results", () => {
  const rows = [1, 5, 91].map((n) =>
    post(n, "टांडा–अकबरपुर–कटेहरी कॉर्ड रेल लाइन", n, "2026-12-26T18:30:00Z"),
  );
  const data = run([
    ...rows,
    post(9, "Tanda", null),
    post(10, "Tanda", 888, asOf),
  ]);
  assert.equal(data.eligible, 3);
  assert.deepEqual(data.weekdays, [{ name: "Sunday", count: 3, median: 8 }]);
  assert.equal(data.times[0].name, "00:00–05:59");
  assert.equal(data.topics[0].name, "Tanda–Katehari chord line");
  assert.equal(data.examples[0].engagement, 94);
  assert.equal(data.stale, false);
  assert.equal(run([], [], stations, "2026-12-31").stale, true);
});
test("route questions use recognized themes without copying claims, names or contact details", () => {
  const p = post(1, "1984 में टांडा–बस्ती रेल लाइन, 9876543210 PRIVATE मंजूरी मिल गई");
  const data = run([p], [], [stations[0]]);
  assert.equal(theme(data.examples[0]), "Tanda–Basti rail link");
  assert.match(data.weekPlan[0].draft.body, /टांडा–बस्ती/);
  assert.doesNotMatch(data.weekPlan[0].draft.body, /1984|987654|PRIVATE|मंजूरी/);
  assert.equal(
    theme({ text: "Tanda to Basti rail demand", topic: "Other" }),
    "Tanda–Basti rail link",
  );
  assert.equal(
    theme({
      text: "train https://example.com/tanda-basti #Tanda",
      topic: "Other",
    }),
    "Other",
  );
  assert.equal(
    followUp("Tanda–Basti rail link"),
    data.weekPlan[0].draft.body.split("\n\n")[1],
  );
});
test("a saved draft or a published caption blocks the same normalized suggestion, even with hashtags", () => {
  const first = run([], [], [stations[0]]).weekPlan[0].draft;
  const data = run(
    [],
    [{ ...first, state: "Draft", body: first.body + " #Train" }],
    [stations[0]],
  );
  assert.equal(
    data.weekPlan.some((d) => d.draft?.body === first.body),
    false,
  );
  assert.equal(
    run([post(1, first.body)], [], [stations[0]]).weekPlan.some(
      (d) => d.draft?.body === first.body,
    ),
    false,
  );
  assert.equal(
    run([], [], []).weekPlan.some((d) => d.draft),
    false,
  );
});
