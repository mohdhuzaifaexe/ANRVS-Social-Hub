import test from "node:test";
import assert from "node:assert/strict";
import { random, hashPassword, matches } from "../lib/password.mjs";
import {
  idea,
  suggest,
  stations,
  changeStation,
  topicDraft,
  isBuiltInStation,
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
