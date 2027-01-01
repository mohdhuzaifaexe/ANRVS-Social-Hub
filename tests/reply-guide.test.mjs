import test from "node:test";
import assert from "node:assert/strict";
import { analyzeComment } from "../lib/assistant.ts";
import {
  checkClaim,
  contextFor,
  duplicateReply,
  parentCaption,
  relatedRecords,
  replyOptions,
  replyStyles,
} from "../lib/reply-guide.ts";

const guide = (text, post = "", alt = false) =>
  replyOptions(text, post, analyzeComment(text), alt);

test("two sets of three distinct Hindi styles for the same comment", () => {
  assert.deepEqual(replyStyles, ["Short", "Detailed", "Professional"]);
  for (const text of [
    "Bahut jaruri hai train",
    "अकबर पुर जंक्शन से बसखारी आजमगढ़ का सर्वे हुआ थ",
    "अति सुन्दर",
    "टांडा से ट्रेन कब चलेगी?",
    "कोच इंडिकेटर काम नहीं करता",
    "सब झूठ है",
    "thank you",
    "ठहराव चाहिए",
    "PNR 1234567890",
    "कॉर्ड लाइन पर दिल्ली तक सीधी ट्रेन चलेगी? बस्ती तक क्या होगा?",
  ]) {
    const all = [...guide(text).variants, ...guide(text, "", true).variants];
    assert.equal(new Set(all).size, 6, text);
    for (const s of all) {
      assert.match(s, /[अ-ह]/u);
      assert.ok(s.length <= 1200);
      assert.doesNotMatch(s, /1234567890|https?:/);
    }
  }
});
test("an explicit survey route wins over the parent caption and asks for a reference", () => {
  const result = guide(
    "अकबर पुर जंक्शन से बसखारी आजमगढ़ का सर्वे हुआ थ",
    "टांडा से यात्री ट्रेन",
  );
  assert.equal(result.topic, "Survey");
  assert.ok(result.mismatch && result.warn);
  for (const s of result.variants) {
    assert.match(s, /अकबरपुर–बसखारी–आजमगढ़/);
    assert.match(s, /पत्र|वर्ष|संदर्भ/);
    assert.doesNotMatch(s, /टांडा|सर्वे पूरा हो गया/);
  }
});
test("use one saved topic for a short implicit question without borrowing a date or name", () => {
  const result = guide("kab hoga?", "SECRET लिफ्ट 18 जनवरी 2099 को शुरू होगी");
  assert.equal(result.topic, "Lift");
  assert.equal(result.implicit, true);
  for (const s of result.variants) {
    assert.match(s, /लिफ्ट/);
    assert.doesNotMatch(s, /2099|SECRET|जनवरी/);
  }
  assert.equal(guide("कब होगा?", "लिफ्ट और पानी").topic, undefined);
  assert.equal(guide("ये बहुत अच्छा है", "लिफ्ट").topic, undefined);
  assert.equal(guide("कब होगा?").implicit, false);
  assert.equal(guide("टिकट मशीन", "लिफ्ट").implicit, false);
});
test("support, missing facilities, denials and possible private data keep distinct suggestions", () => {
  const t = guide("Bahut jaruri hai train");
  assert.match(t.variants[1], /यात्री ट्रेन/);
  assert.match(t.variants[1], /रूट/);
  assert.doesNotMatch(
    guide("train jaruri nahi hai").variants.join(" "),
    /समर्थन/,
  );
  assert.doesNotMatch(
    guide("ठहराव नहीं चाहिए").variants.join(" "),
    /ठहराव के सुझाव के लिए धन्यवाद/,
  );
  assert.match(guide("पानी नहीं मिलता है").variants[1], /पानी|पेयजल/);
  const secret = guide("सर्वे हुआ था 9876543210", "यात्री ट्रेन");
  assert.equal(secret.topic, undefined);
  assert.doesNotMatch(secret.variants.join(" "), /9876543210|सर्वे|ट्रेन/);
});
test("parent post must belong to the exact Page and be unique in the snapshot", () => {
  const posts = [
    { id: "15_25", text: "first" },
    { id: "15_26", text: "second" },
  ];
  assert.equal(parentCaption("15:15_26:26_123", "15", posts), "second");
  for (const key of [
    "15:15_99:33",
    "88:15_25:33",
    "15:15_25:",
    "15:15_25:33:4",
    "15:15_25:wrong",
    "15:99_25:33",
  ])
    assert.equal(parentCaption(key, "15", posts), "");
  assert.equal(parentCaption("15:15_25:33", "15", posts.concat(posts)), "");
  assert.equal(parentCaption("15:15_25:33", null, posts), "");
});
test("records use the latest revision, stay scoped to the station and omit internal fields", () => {
  const r = {
    topic: "t",
    revision: 1,
    station: "Tanda",
    kind: "Demand",
    title: "old",
    evidence: "RTI reply",
    source: "https://example.org/public",
    notes: "SECRET",
    reference: "SECRET",
    status: "SECRET",
    editor: "SECRET",
    document_date: "2026-10-03",
  };
  const log = [
    { ...r, revision: 2, title: "Tanda passenger service" },
    r,
    {
      ...r,
      topic: "y",
      kind: "Project",
      title: "Bridge",
      source: "javascript:alert(1)",
      evidence: "None",
    },
    { ...r, topic: "z", station: "Malipur" },
    {
      ...r,
      topic: "k",
      title: "Station",
      source: "https://user:p@example.org",
    },
    { ...r, topic: "j", evidence: "None" },
  ];
  const ctx = contextFor("ट्रेन कब चलेगी?", "", analyzeComment("ट्रेन कब चलेगी?"));
  const records = relatedRecords(log, "Tanda", ctx);
  assert.equal(records.length, 3);
  assert.deepEqual(records[0], {
    ref: { topic: "t", revision: 2 }, survey: false,
    title: "Tanda passenger service",
    type: "RTI reply",
    date: r.document_date,
    link: r.source,
    match: true,
    checked: false,
  });
  assert.ok(records.slice(1).every((rec) => !rec.link && !rec.match));
  assert.doesNotMatch(JSON.stringify(records), /SECRET|old|javascript|user:p/);
  assert.deepEqual(relatedRecords(log, "", ctx), []);
  assert.deepEqual(
    relatedRecords([{ ...r, revision: 2, evidence: "None" }, r], "Tanda", ctx),
    [],
  );
});
test("reply history compares the same platform and skips the current draft and all posts", () => {
  const body = "कृपया अपना सुझाव और यात्रा की दिशा साझा करें";
  const r = {
    id: 1,
    platform: "Facebook",
    kind: "Reply",
    body,
    state: "Draft",
  };
  const skip = [
    r,
    { ...r, id: 2, platform: "X" },
    { ...r, id: 3, kind: "Post" },
  ];
  assert.equal(duplicateReply(body, skip, "Facebook", 1), undefined);
  assert.equal(duplicateReply("🙏", skip, "Facebook"), undefined);
  assert.deepEqual(duplicateReply(body + "। 🙏 #Railways", skip, "Facebook"), {
    id: 1,
    state: "Draft",
    exact: true,
  });
  const more = { ...r, id: 4, body: body + " धन्यवाद" };
  assert.equal(duplicateReply(body, [more], "Facebook").exact, false);
  assert.equal(duplicateReply(body, [more, r], "Facebook").id, 1);
  assert.equal(
    duplicateReply("ट्रेन 12345", [{ ...r, body: "ट्रेन 12346" }], "Facebook"),
    undefined,
  );
});
test("wording warnings mark possible announcements and never supply a verdict", () => {
  for (const msg of [
    "रेलवे से मंजूरी मिल गई है",
    "Train will start tomorrow",
    "सर्वे पूरा हुआ",
    "तारीख तय हो गई",
    "स्वीकृत किया गया",
  ]) {
    assert.ok(checkClaim(msg), msg);
    assert.ok(guide(msg).warn);
  }
  assert.ok(!checkClaim("कृपया सर्वे रिपोर्ट का संदर्भ दें।"));
});

test("standalone agreement thanks the reader without asking for a station or asserting approval", () => {
  const post = "🚆 टांडा रेलवे स्टेशन पर यात्री ट्रेन सेवा बहाल की जाए! 1993 से बंद यात्री ट्रेन सेवा का इंतजार आखिर कब खत्म होगा?";
  for (const text of ["Haa bilkul", "Han bilkul!", "HAAN, BILKUL SAHI", "हाँ बिल्कुल", "बिलकुल सही है", "जी बिल्कुल 🙏", "सहमत हूँ"]) {
    const a = analyzeComment(text, post);
    assert.equal(a.intent, "Agreement", text);
    assert.equal(a.tone, "Supportive");
    const choices = [false, true].flatMap((alt) => replyOptions(text, post, a, alt).variants);
    assert.equal(new Set(choices).size, 6);
    assert.match(choices[1], /यात्री ट्रेन सेवा की बहाली/);
    assert.match(choices[2], /बहाली की मांग/);
    assert.doesNotMatch(choices.join(" "), /स्टेशन|मार्ग|1993|मंज़?ूर|चलेगी|\?/);
  }
});

test("qualified agreement, denials, privacy and ambiguous captions stay distinct", () => {
  for (const text of ["Bilkul nahi", "हाँ बिल्कुल नहीं", "Haa bilkul?", "Haa bilkul, lekin train kab chalegi?", "बिल्कुल गलत खबर", "हाँ बिल्कुल 9876543210"]) {
    assert.notEqual(analyzeComment(text).intent, "Agreement", text);
  }
  for (const post of ["", "पानी की समस्या", "यात्री ट्रेन सेवा बहाल नहीं की जाए", "पानी की समस्या। यात्री ट्रेन सेवा बहाल की जाए"]) {
    const a = analyzeComment("Haa bilkul", post);
    assert.equal(a.restoration, false);
    assert.doesNotMatch(replyOptions("Haa bilkul", post, a).variants.join(" "), /बहाली|स्टेशन|मार्ग/);
  }
});
