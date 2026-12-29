import test from "node:test";
import assert from "node:assert/strict";
import {
  adaptCaption,
  analyzeComment,
  currentRecords,
  makeCaption,
  recommendations,
  similarPost,
  sourceHint,
} from "../lib/assistant.ts";
const day = "2026-12-29";
const row = { station: "Tanda", name: "Tanda", hindi: "टांडा", code: "TD" };
const record = {
  station: "Tanda",
  kind: "Demand",
  topic: "one",
  revision: 1,
  title: "ट्रेन बहाली मंजूर!",
  status: "Proposed",
  evidence: "RTI reply",
  source: "https://example.org/public",
  notes: "secret",
  reference: "private",
};
const desk = {
  directory: [row, { station: "K", name: "Sample", hindi: "नमूना", code: "NP" }],
  log: [record],
  items: [],
};
const pick = recommendations(desk, day, "")[0];
const post = makeCaption(pick, "Facebook", true);
test("latest status wins even when log rows arrive out of order", () => {
  for (const status of ["Resolved", "Closed", "Completed"]) {
    assert.equal(
      currentRecords([{ ...record, revision: 2, status }, record]).length,
      0,
    );
  }
  assert.equal(recommendations(desk, day, "").length, 2);
  assert.equal(pick.record.topic, "one");
});
test("an RTI record supplies a question and a separate source without publishing claims or notes", () => {
  assert.equal(post.category, "Question");
  assert.equal(post.source, record.source);
  assert.match(post.body, /टांडा/);
  assert.doesNotMatch(post.body, /मंजूर|secret|private|Proposed|https/);
  assert.notEqual(post.body, adaptCaption(post, desk, day, "X"));
  assert.equal(
    adaptCaption({ ...post, body: "My edit" }, desk, day, "X"),
    undefined,
  );
  const plain = makeCaption(pick, "Instagram", false);
  assert.doesNotMatch(adaptCaption(plain, desk, day, "X"), /#/);
});
test("recent repeats and today's plans lower the priority in IST", () => {
  const i = {
    ...post,
    updated: "2026-12-22T18:30:00Z",
    due: day + "T09:00",
    state: "Draft",
  };
  const list = recommendations({ ...desk, items: [i] }, day, "");
  assert.equal(list[0].row.station, "K");
  assert.equal(list.find((x) => x.row.station === "Tanda").recent, 1);
  assert.equal(
    recommendations(
      {
        ...desk,
        items: [{ ...i, updated: "2026-12-22T18:29:59Z", due: null }],
      },
      day,
      "",
    )[0].recent,
    0,
  );
});
test("repeat detector ignores hashtags, other platforms, stations, replies and the open draft", () => {
  const old = { ...post, id: 1, body: post.body + " #Rail" };
  assert.equal(similarPost(post, [old]).id, 1);
  assert.equal(similarPost(post, [old], 1), undefined);
  for (const change of [
    { kind: "Reply" },
    { platform: "X" },
    { station: "Other" },
  ])
    assert.equal(similarPost(post, [{ ...old, ...change }]), undefined);
  assert.equal(similarPost({ ...post, body: "different" }, [old]), undefined);
});
test("questions, mixed complaints, support and possible personal data", () => {
  assert.equal(
    analyzeComment("धन्यवाद, कब तक ट्रेन चलेगी?").intent,
    "Date or approval",
  );
  assert.equal(
    analyzeComment("अकबरपुर स्टेशन पर पानी की समस्या है").intent,
    "Complaint",
  );
  assert.equal(
    analyzeComment("Thanks but coach indicator not working").tone,
    "Mixed",
  );
  assert.equal(
    analyzeComment("train kab shuru hogi").intent,
    "Date or approval",
  );
  assert.equal(analyzeComment("समर्थन है").tone, "Supportive");
  const result = analyzeComment("train kab? ९८७६५ ४३२१०");
  assert.equal(result.sensitive, true);
  assert.doesNotMatch(result.reply, /९८७६५/);
});
test("possible approvals trigger an evidence reminder without a verdict", () => {
  assert.match(
    sourceHint({ ...post, body: "परियोजना मंज़ूर हो गई", source: "" }),
    /without a source/,
  );
  assert.match(sourceHint({ ...post, category: "Official update" }), /scope/);
  assert.equal(sourceHint(post), "");
});
