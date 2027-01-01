import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
const hook = registerHooks({
  resolve(name, context, next) {
    return next(
      context.parentURL?.endsWith("/lib/weekly.ts") && /^\.\/[a-z-]+$/.test(name)
        ? name + ".ts"
        : name,
      context,
    );
  },
});
const { weekly, previousWeek, weekWindow, weeklyCSV } = await import("../lib/weekly.ts");
hook.deregister();

const directory = ["Tanda", "Akbarpur Junction", "Katehari", "Malipur"].map((name, i) => ({
  station: name,
  name,
  hindi: ["टांडा", "अकबरपुर जंक्शन", "कटेहरी", "मालीपुर"][i],
}));
const now = Date.parse("2027-01-04T08:00:00Z"),
  asOf = new Date(now).toISOString();
const start = "2026-12-27T18:30:00.000Z",
  end = "2027-01-03T18:30:00.000Z";
const mid = "2026-12-30T08:00:00Z",
  before = "2026-12-27T18:29:59.999Z";
const f = { day: "2027-01-01", station: "*", project: "*" };
const item = {
  id: 1,
  kind: "Post",
  platform: "Facebook",
  state: "Shared",
  station: "Tanda",
  facebook_post_id: "11_1",
  category: "Official update",
  source: "https://example.org/doc",
};
const project = {
  topic: "p",
  station: "Tanda",
  kind: "Project",
  title: "परियोजना",
  revision: 1,
  updated: start,
  status: "Proposed",
  notes: "internal note",
};
const proof = {
  claim_type: "Railway response",
  issuer: "Division",
  page_ref: "2",
  excerpt: "private excerpt",
  reviewer: 3,
  reviewed_at: mid,
};
const record = {
  ...project,
  kind: "Issue",
  topic: "issue",
  actor: 1,
  author: 2,
  title: "Lighting",
  evidence: "Official notice",
  document_date: "2026-12-20",
  source: item.source,
  source_checked: true,
  proof,
};
const desk = {
  proofReady: true,
  facebook: { page_id: "11", synced: asOf },
  directory,
  items: [],
  log: [],
  members: [],
};
const post = (id = 1, options = {}) => ({
  id: "11_" + id,
  text: "टांडा–अकबरपुर–कटेहरी कॉर्ड लाइन",
  published: mid,
  link: "https://www.facebook.com/11/posts/" + id,
  reactions: 320,
  comments: 36,
  shares: 3,
  views: 3600,
  unique: 1100,
  ...options,
});
const report = { asOf, posts: [post()] };
const value = (rows, key) => rows.find((m) => m.label === key).value;
const comment = (id, more = {}) => ({
  id: String(id),
  created: mid,
  text: "Update?",
  truncated: false,
  hidden: false,
  ...more,
});
const inbox = (comments, tags = {}) => ({
  tags,
  posts: [post(1, { published: before })],
  threads: { "11_1": { comments, synced: asOf } },
  seen: 0,
  version: 1,
});
const build = (overrides = {}, posts = report, feed = null, filters = {}, time = now) =>
  weekly({ ...desk, ...overrides }, posts, feed, { ...f, ...filters }, time);

test("Monday IST to next Monday excludes the next midnight, including at New Year", () => {
  assert.equal(previousWeek(Date.parse(end)), "2026-12-28");
  assert.equal(previousWeek(Date.parse(end) - 1), "2026-12-21");
  assert.deepEqual(weekWindow(f.day), {
    from: "2026-12-28",
    to: "2027-01-03",
    start: Date.parse(start),
    end: Date.parse(end),
  });
  const w = build(
    {},
    {
      asOf,
      posts: [before, start, "2027-01-03T18:29:59.999Z", end].map((published, i) =>
        post(i, { published }),
      ),
    },
  );
  assert.deepEqual(
    w.posts.map((p) => p.day),
    ["2027-01-03", "2026-12-28"],
  );
});
test("three-station post counted once, 359 interactions supply no railway evidence", () => {
  for (const station of ["*", "Tanda", "Akbarpur Junction", "Katehari", "Malipur"]) {
    const w = build({}, { asOf, posts: [post(), post()] }, null, { station });
    const expected = station === "Malipur" ? 0 : 1;
    assert.equal(w.posts.length, expected);
    assert.equal(value(w.social, "Lifetime interactions"), expected ? 359 : null);
    assert.equal(value(w.metrics, "Railway responses"), 0);
    assert.equal(
      weeklyCSV(w)
        .split("\r\n")
        .filter((row) => row.includes(',"Post",')).length,
      expected,
    );
  }
});
test("partial sync preserves missing values and zeros and never adds overlapping audiences", () => {
  const w = build(
    {},
    {
      asOf: mid,
      more: true,
      posts: [post(), post(2, { reactions: 0, comments: null, shares: 0, views: null })],
    },
  );
  assert.equal(w.topics[0].partial, true);
  assert.equal(w.posts[1].engagement, 0);
  assert.match(w.warnings.join(" "), /Older posts.*before the end.*missing/);
  assert.equal(
    w.social.some((m) => m.value === 2200),
    false,
  );
  assert.equal(weeklyCSV(w).includes('"2200"'), false);
  assert.match(weeklyCSV(w), /"0","","0","0","","1100","Partial"/);
  const empty = build({}, { asOf, posts: [] }, inbox([]));
  assert.equal(value(empty.social, "Posts published"), 0);
  assert.equal(value(empty.reply, "Pending"), 0);
  assert.equal(value(empty.reply, "Median first reply"), null);
  const none = build({ proofReady: false }, null);
  assert.equal(value(none.metrics, "Railway responses"), null);
  assert.equal(value(none.reply, "Pending"), null);
  assert.equal(value(none.social, "Posts published"), null);
});
test("project and station filters scope topics, inbox, evidence and exported rows together", () => {
  const tags = { "11_1": { stations: ["Tanda"], project: "p" } };
  for (const [station, projectKey, n] of [
    ["Tanda", "p", 1],
    ["Malipur", "p", 0],
    ["Tanda", "", 0],
  ]) {
    const w = build(
      { log: [{ ...project, follow_up: "2027-01-02" }] },
      { ...report, tags },
      inbox([comment(1)], tags),
      { station, project: projectKey },
    );
    assert.equal(w.posts.length, n);
    assert.equal(value(w.reply, "Pending"), n);
    assert.equal(value(w.metrics, "Due this week"), n);
    assert.equal(w.records.length, n);
    assert.equal(weeklyCSV(w).includes(',"Station record",'), !!n);
  }
});
test("comment cohort includes older posts, deduplicates, excludes own and ignored, times only confirmed deliveries", () => {
  const reply = (id, minutes, confirmed = true) => ({
    ...item,
    kind: "Reply",
    facebook_comment: "11:11_1:" + id,
    facebook_delivery: confirmed ? "Sent" : null,
    facebook_reply_id: confirmed ? "42" : null,
    updated: new Date(Date.parse(mid) + minutes * 60000).toISOString(),
  });
  const feed = inbox([
    comment(1),
    comment(1),
    comment(2, { replyCheck: { found: true, checked: mid } }),
    comment(3),
    comment(4, { replyCheck: { found: true, checked: mid } }),
    comment(5),
    comment(6, { own: "Page" }),
    comment(7, { moderation: { action: "Ignore" } }),
    comment(8, { created: end }),
    comment(9, { created: before }),
  ]);
  const w = build({ items: [reply(1, 10), reply(2, 30), reply(3, 60, false)] }, report, feed);
  assert.deepEqual(
    w.reply.map((m) => m.value),
    [5, 1, 1, 1, 3, 20 * 60000, 2],
  );
  assert.equal(
    value(
      build({}, report, inbox([comment(1)]), {}, Date.parse(mid) + 86400000).reply,
      "Pending over 24h",
    ),
    0,
  );
  const manual = build({ items: [reply(1, 60, false)] }, report, inbox([comment(1)]));
  assert.equal(value(manual.reply, "Median first reply"), null);
  assert.equal(value(manual.reply, "Timed replies"), 0);
});
test("only an independently reviewed source supports a railway response and matching official post", () => {
  for (const [entry, expected] of [
    [record, 1],
    [{ ...record, source_checked: false }, 0],
    [{ ...record, proof: { ...proof, reviewer: record.actor } }, 0],
    [{ ...record, proof: { ...proof, reviewed_at: end } }, 0],
  ]) {
    const w = build({ items: [item], log: [entry, entry] });
    for (const label of ["Railway responses", "Reviewed notices", "Checked official updates"])
      assert.equal(value(w.metrics, label), expected, label);
  }
  const survey = build({ log: [{ ...record, proof: { ...proof, claim_type: "Survey" } }] });
  assert.equal(value(survey.metrics, "Railway responses"), 0);
  const unrelated = build({
    items: [{ ...item, source: "https://example.org/different" }],
    log: [record],
  });
  assert.equal(value(unrelated.metrics, "Checked official updates"), 0);
});
test("week-end open reminders, first corrections and proof links respect revision history", () => {
  const linked = {
    ...record,
    status: "Resolved",
    proof: {
      ...proof,
      original_post: "https://example.org/a",
      correction_url: "https://example.org/b",
      resolution_proof: "https://example.org/c",
    },
  };
  const reminders = [
    { ...project, follow_up: "2027-01-03" },
    { ...project, revision: 2, updated: end, status: "Completed" },
    { ...project, topic: "other", follow_up: "2026-12-26" },
    { ...project, topic: "closed", follow_up: "2027-01-02", status: "Completed" },
  ];
  const w = build({
    log: [...reminders, linked, { ...linked, revision: 2, updated: mid }, linked],
  });
  for (const name of [
    "Due this week",
    "Overdue",
    "Corrections",
    "Resolved with proof",
    "Railway responses",
  ])
    assert.equal(value(w.metrics, name), 1, name);
  const earlier = { ...linked, updated: before, proof: { ...linked.proof, reviewed_at: before } };
  const repeated = build({ log: [earlier, { ...linked, revision: 2 }] });
  for (const name of ["Corrections", "Resolved with proof", "Railway responses"])
    assert.equal(value(repeated.metrics, name), 0);
  const unproven = build({ log: [{ ...record, status: "Resolved" }] });
  assert.equal(value(unproven.metrics, "Resolved with proof"), 0);
});
test("weekly UTF-8 CSV protects formulas and excludes raw text, private fields, links, identifiers and tokens", () => {
  const w = build(
    {
      log: [
        { ...record, title: "\t=HYPERLINK(1)", reference: "hidden-ref" },
        { ...project, title: "टांडा", follow_up: "2027-01-01" },
      ],
      items: [item],
    },
    {
      asOf,
      posts: [post(1, { text: "Tanda private post", link: "https://a.org?access_token=fake" })],
    },
    inbox([comment(1, { text: "private comment", authorId: "author-secret" })]),
  );
  const csv = weeklyCSV(w);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.match(csv, /टांडा/);
  assert.match(csv, /' =HYPERLINK/);
  assert.doesNotMatch(
    csv,
    /internal note|private excerpt|private post|hidden-ref|private comment|author-secret|access_token|https:|11_1/,
  );
});

test("a snapshot before the week is unavailable, not a measured zero", () => {
  const old = inbox([]);
  old.threads["11_1"].synced = before;
  const w = build(
    { facebook: { ...desk.facebook, status: "Reconnect" } },
    { asOf: before, posts: [] },
    old,
  );
  assert.equal(value(w.social, "Posts published"), null);
  assert.equal(value(w.metrics, "Checked official updates"), null);
  assert.equal(value(w.reply, "Pending"), null);
  assert.match(w.warnings.join(" "), /connection.*No comment sync/);
  assert.equal(build({ proofReady: false }).posts[0].official, null);
  const limited = build({}, { asOf, more: true, posts: [post(1, { published: end })] });
  assert.equal(value(limited.social, "Posts published"), null);
});

test("a capped thread with only newer visible comments cannot prove a historical zero", () => {
  const feed = inbox([comment(1, { created: end })]);
  const thread = feed.threads["11_1"];
  thread.atLimit = true;
  const w = build({}, report, feed);
  assert.equal(value(w.reply, "Pending"), null);
  assert.match(weeklyCSV(w), /"Pending","","comments"/);
  thread.comments.push(comment(2));
  const partial = build({}, report, feed);
  assert.equal(value(partial.reply, "Pending"), 1);
  assert.match(partial.warnings.join(" "), /Comment coverage is partial/);
  assert.equal(value(build({}, report, inbox([])).reply, "Pending"), 0);
});
