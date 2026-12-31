import assert from "node:assert/strict";
import test from "node:test";
import { followLabel, followUps, latestRecords } from "../lib/evidence.ts";
import { indiaDay } from "../lib/calendar.ts";
import { evidenceState, sourceReply, sourceState } from "../lib/reply-guide.ts";

test("only latest open revisions with a date create reminders across stations", () => {
  const row = {
    topic: "a",
    title: "Water",
    revision: 1,
    station: "Tanda",
    status: "Submitted",
    follow_up: "2026-12-30",
  };
  const log = [
    { ...row, revision: 2, follow_up: "2027-01-02" },
    row,
    { ...row, station: "Malipur", topic: "b" },
    ...["Closed", "Completed", "Resolved"].flatMap((status) => [
      { ...row, topic: status },
      { ...row, topic: status, revision: 2, status },
    ]),
    { ...row, topic: "e", revision: 2, follow_up: null },
    { ...row, topic: "e" },
  ];
  assert.equal(latestRecords(log).length, 6);
  assert.deepEqual(
    followUps(log).map((r) => r.topic),
    ["b", "a"],
  );
  assert.equal(latestRecords(log)[0].revision, 2);
});

test("follow-ups become due at IST midnight, including at New Year", () => {
  const day = "2027-01-01";
  const midnight = Date.parse("2026-12-31T18:30:00Z");
  assert.equal(followLabel(day, indiaDay(midnight - 1)), "Upcoming");
  assert.equal(followLabel(day, indiaDay(midnight)), "Due today");
  assert.equal(followLabel(day, indiaDay(midnight + 86400000)), "Overdue");
});

test("source age uses the document date, independent of recent edits", () => {
  const today = "2026-12-31";
  const r = {
    evidence: "RTI reply",
    document_date: "2026-10-03",
    updated: today,
    source_checked: true,
  };
  assert.equal(evidenceState(r, today), "Document checked");
  assert.match(
    evidenceState({ ...r, document_date: "2026-10-02" }, today),
    /90\+/,
  );
  assert.equal(
    evidenceState({ ...r, source_checked: false }, today),
    "Document not checked",
  );
  assert.equal(sourceState("None", today, true, today), "No document");
  assert.match(sourceState("RTI reply", "2027-01-01", true, today), /Future/);
  assert.match(
    sourceState("Official notice", "2026-02-29", true, today),
    /Check document/,
  );
});

test("source replies expose only a fixed subject, document type and date for a checked topic match", () => {
  const today = "2026-12-31";
  const r = {
    match: true,
    type: "RTI reply",
    date: "2026-12-20",
    checked: true,
    title: "SECRET",
    link: "https://private.invalid",
    notes: "SECRET",
    status: "Sanctioned",
    reference: "SECRET",
  };
  const reply = (patch) =>
    sourceReply({ ...r, ...patch }, "Train stops", today);
  assert.match(reply({}), /ठहराव.*20 दिसंबर 2026.*आरटीआई/u);
  assert.match(reply({ type: "Official notice" }), /आधिकारिक सूचना/u);
  assert.doesNotMatch(reply({}), /SECRET|Sanctioned|https|मंजूरी|स्वीकृत/u);
  for (const patch of [
    { checked: false },
    { date: "2027-01-01" },
    { date: "2025-12-31" },
    { date: null },
    { type: "Project" },
  ]) {
    assert.match(reply(patch), /लिंक/u);
    assert.doesNotMatch(reply(patch), /20\d\d|SECRET|आरटीआई/u);
  }
  assert.equal(reply({ match: false }), "");
  assert.equal(sourceReply(r, undefined, today), "");
  assert.equal(sourceReply(r, "untrusted", today), "");
});
