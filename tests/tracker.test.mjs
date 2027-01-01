import test from "node:test";
import assert from "node:assert/strict";
import { classify, tracker } from "../lib/tracker.ts";
import { readExport, projectExport, mappingProblem } from "../lib/tracker-csv.mjs";

const header = "external_id,station_code,record_type,title,document_date,source_url,updated_at";
const today = "2026-12-31";
const stations = [
  { station: "permanent", name: "Renamed station", code: "TD" },
  { station: "other", name: "Malipur", code: "MLPR" },
];
const updated = "2026-12-10T03:30:00+05:30";
const base = [
  "0009",
  "td",
  "Demand",
  "यात्री सेवा",
  "2026-12-01",
  "https://example.org/source",
  updated,
];
function row(changes = {}) {
  return base.map((value, i) => changes[i] ?? value).join(",");
}
const read = (lines, links = [], directory = stations) =>
  classify([header, ...lines].join("\r\n"), directory, links, today);
const payload = {
  id: "0009",
  code: "TD",
  station: "permanent",
  kind: "Demand",
  title: base[3],
  date: base[4],
  url: base[5],
  updated,
};
const link = { topic: "t", active: true, revision: 7, local_title: "Team title", payload };

test("Tracker accepts reordered UTF-8 headings, Hindi, escaped quotes, leading zeros and blank references", () => {
  const parts = header.split(",");
  [parts[0], parts[1]] = [parts[1], parts[0]];
  const csv =
    "\uFEFF" +
    parts.join(",") +
    "\r\n" +
    row({ 0: "TD", 1: "0009", 3: '"पानी, ""लाइट"""', 4: "", 5: "" });
  const [r] = classify(csv, stations, [], today);
  assert.equal(r.status, "New");
  assert.equal(r.id, "0009");
  assert.equal(r.title, 'पानी, "लाइट"');
  assert.equal(r.station, "permanent");
  assert.equal(r.name, "Renamed station");
});
test("malformed headings, broken quotes, invalid dates and unknown or ambiguous codes stop import", () => {
  for (const file of [
    "",
    header,
    header.replace("external_id", "station_code") + "\n" + row(),
    header + "\n" + row({ 3: '"x' }),
    header + "\n" + row({ 3: '"abc"x' }),
    "अ".repeat(9000),
    header + "\n" + (row() + "\n").repeat(101),
  ])
    assert.throws(() => classify(file, stations, [], today));
  for (const changes of [
    { 0: "" },
    { 1: "XYZ" },
    { 2: "Approved" },
    { 3: "=SUM(1)" },
    { 4: "2026-02-29" },
    { 4: "2027-02-01" },
    { 6: "2026-10-10" },
    { 6: "2026-02-30T00:00:00Z" },
  ]) {
    const [r] = read([row(changes)]);
    assert.equal(r.status, "Invalid");
    assert.equal(r.eligible, false);
  }
  assert.equal(read([row()], [], [...stations, stations[0]])[0].status, "Invalid");
});
test("Tracker rejects non-public source syntax and credentials without opening links", () => {
  for (const url of [
    "javascript:alert(1)",
    "http://example.org",
    "https://u:p@example.org",
    "https://127.0.0.1/",
    "https://localhost/",
    "https://[::1]",
    "https://example.org/?token=private",
    "https://example.org\\@evil.org",
    "https://example.org/%2z",
  ]) {
    assert.equal(read([row({ 5: url })])[0].status, "Invalid", url);
  }
});
test("a repeated row counts once and conflicting versions of one CSV ID are both blocked", () => {
  assert.deepEqual(
    read([row(), row()]).map((r) => r.status),
    ["New", "Duplicate"],
  );
  for (const result of read([row(), row({ 3: "Changed" })])) {
    assert.equal(result.status, "Conflict");
    assert.equal(result.eligible, false);
  }
  assert.equal(read([row()], [link])[0].status, "Duplicate");
  const changed = read(
    [row({ 5: "https://example.org/two", 6: "2026-12-11T10:00:00Z" })],
    [link],
  )[0];
  assert.equal(changed.status, "Conflict");
  assert.equal(changed.eligible, true);
  assert.equal(changed.previous.url, base[5]);
  assert.equal(changed.localTitle, link.local_title);
  for (const change of [
    { 1: "MLPR" },
    { 2: "Project" },
    { 3: "Old", 6: "2026-12-09T00:00:00Z" },
    { 5: "https://example.org/same-time" },
  ])
    assert.equal(read([row(change)], [link])[0].eligible, false);
  const restored = read([row()], [{ ...link, active: false }])[0];
  assert.equal(restored.status, "Conflict");
  assert.equal(restored.eligible, true);
});
test("preview cannot write or take a client-supplied database, station key or confirmation shortcut", async () => {
  const connection = {
    async query(sql) {
      if (sql.startsWith("SELECT to_regclass")) return { rows: [{ name: null }] };
      assert.match(sql, /^SELECT station,code,name FROM stations ORDER BY station$/);
      return { rows: stations };
    },
  };
  const me = { id: 5, role: "Admin" },
    input = { action: "trackerPreview", csv: header + "\n" + row() };
  const result = await tracker(connection, me, input, today);
  assert.equal(result.ready, false);
  assert.equal(result.rows[0].status, "New");
  await assert.rejects(tracker(connection, me, { ...input, database: "remote" }, today));
  const apply = {
    ...input,
    stamp: result.stamp,
    rows: [1],
    action: "trackerImport",
    confirm: true,
  };
  await assert.rejects(tracker(connection, me, apply, today), { status: 409 });
  for (const props of [{ station: "other" }, { confirm: false }, { rows: [] }, { publish: true }]) {
    await assert.rejects(tracker(connection, me, { ...apply, ...props }, today), {
      name: "ZodError",
    });
  }
  for (const role of ["Creator", "Viewer", "Reviewer"])
    await assert.rejects(tracker(null, { role }, input, today), { status: 403 });
});

test("mapping projects only seven fields and keeps quoted Hindi, times and string IDs", () => {
  const text =
    '\uFEFFstaff_notes,Record ID,Station__Code,Record Type,Title,Document Date,Source Link,Last Updated\r\n"SECRET,\nPRIVATE",0008,TD,Issue,"टांडा, ""रोशनी""",,,' +
    updated;
  const parsed = readExport(text);
  const csv = projectExport(parsed);
  assert.doesNotMatch(csv, /SECRET|PRIVATE|staff_notes/);
  const [r] = classify(csv, stations, [], today);
  assert.equal(r.id, "0008");
  assert.equal(r.title, 'टांडा, "रोशनी"');
  assert.equal(r.updated, updated);
  assert.equal(r.status, "New");
  assert.throws(() => classify(text, stations, [], today));
});
test("an ambiguous match or missing reference requires an explicit choice", () => {
  const file = readExport(
    "tracker_id,record_id,station_code,title,record_type,updated_at\n0007,8,TD,Issue title,Issue," +
      updated,
  );
  assert.equal(file.mapping[0], -1);
  assert.throws(() => projectExport(file));
  file.mapping[0] = 0;
  assert.throws(() => projectExport(file));
  file.mapping[4] = -2;
  file.mapping[5] = -2;
  assert.equal(classify(projectExport(file), stations, [], today)[0].id, "0007");
  for (const index of [-2, -1, 3, 100, 1.5]) {
    file.mapping[0] = index;
    assert.ok(mappingProblem(file.mapping, file.names.length));
    assert.throws(() => projectExport(file));
  }
});
test("mapping rejects report exports, duplicate headers, irregular widths and large files", () => {
  assert.throws(() => readExport("Week start IST,Metric or topic,Value\na,b,c"), /weekly report/);
  for (const text of [
    header + "\n" + row() + ",extra",
    header + "\n" + row().slice(0, row().indexOf(",")),
    header.replace("source_url", "TITLE") + "\n" + row(),
    header + "\n" + (row() + "\n").repeat(101),
    header + "\n" + row({ 3: "अ".repeat(9000) }),
    header + "\n" + row({ 3: '"open' }),
  ])
    assert.throws(() => readExport(text));
});
test("mapped rows keep server decisions for duplicates, formula text and stale corrections", async () => {
  const csv = projectExport(
    readExport(
      [
        header,
        row(),
        row(),
        row({ 0: "10", 3: "=1" }),
        row({ 0: "11", 5: "http://example.org" }),
      ].join("\n"),
    ),
  );
  assert.deepEqual(
    classify(csv, stations, [], today).map((r) => r.status),
    ["New", "Duplicate", "Invalid", "Invalid"],
  );
  const old = projectExport(readExport(header + "\n" + row({ 3: "Changed" })));
  assert.equal(classify(old, stations, [link], today)[0].eligible, false);
});
