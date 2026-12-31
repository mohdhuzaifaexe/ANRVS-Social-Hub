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
test("standalone Hindi and Hinglish compliments get a short thank-you", () => {
  for (const text of [
    "ATI sundar",
    "  Ati   Sunder hai! 👏",
    "बहुत सुन्दर है।",
    "अति सुंदर",
    "अतिसुन्दर 🙏",
    "❤️ bahut sundar",
  ]) {
    const result = analyzeComment(text);
    assert.equal(result.tone, "Supportive", text);
    assert.equal(result.intent, "Support", text);
    assert.match(result.reply, /धन्यवाद/);
    assert.doesNotMatch(result.reply, /[?？]|मांग|समर्थन/);
  }
});

test("names, negation and longer comments do not trigger a praise reply", () => {
  for (const text of ["Sundar Nagar", "सुंदर नहीं है", "ati sundar nahi hai"])
    assert.equal(analyzeComment(text).tone, "Neutral", text);
  assert.equal(analyzeComment("अति सुंदर, ट्रेन कब चलेगी?").intent, "Date or approval");
  assert.equal(analyzeComment("ATI sundar, pani nahi hai").intent, "Complaint");
  assert.equal(analyzeComment("अति सुंदर, सब झूठ है").intent, "Skepticism");
  assert.equal(analyzeComment("ATI sundar 9876543210").intent, "Privacy");
});

test("possible approvals trigger an evidence reminder without a verdict", () => {
  assert.match(
    sourceHint({ ...post, body: "परियोजना मंज़ूर हो गई", source: "" }),
    /without a source/,
  );
  assert.match(sourceHint({ ...post, category: "Official update" }), /scope/);
  assert.equal(sourceHint(post), "");
});

test("skepticism and source requests invite verification without a verdict", () => {
  for (const c of ["सब झूठ है", "ye sab jhooth hai", "फर्जी खबर", "fake news"]) {
    const result = analyzeComment(c);
    assert.equal(result.tone, "Negative");
    assert.equal(result.intent, "Skepticism");
    assert.equal(result.evidence, true);
    assert.match(result.reply, /जाँच/);
    assert.doesNotMatch(result.reply, /झूठ|समर्थन/);
  }
  assert.equal(analyzeComment("source kya hai?").intent, "Source request");
  assert.equal(analyzeComment("मंजूरी मिल गई").intent, "Claim to verify");
  assert.equal(analyzeComment("यह झूठ नहीं है").evidence, false);
  assert.equal(analyzeComment("अकबरपुर जंक्शन").question, false);
});
test("a critical chord line question addresses the route and the extension separately", () => {
  const r = analyzeComment(
    "तो फिर क्या टांडा से जो कार्ड लाइन कटेहरी के लिए जा रही है तो क्या टांडा से कुछ गाड़ियां सीधे कटेहरी से अयोध्या और लखनऊ कानपुर होते हुए दिल्ली तक जाएगी और यदि नहीं जाती है तो फिर बकवास है या तो फिर बस्ती गोरखपुर से आगे जा तक जाए",
  );
  assert.equal(r.intent, "Question + Complaint");
  assert.ok(r.multiple && r.question);
  for (const word of ["सर्वे", "मंज़ूरी", "दिल्ली", "बस्ती", "गोरखपुर", "आधिकारिक"])
    assert.ok(r.reply.includes(word));
  assert.doesNotMatch(r.reply, /प्लेटफॉर्म|बकवास|जाएगी|मंज़ूरी मिल गई/);
  const simple = analyzeComment(
    "Tanda se Delhi tak chord line par sidhi train chalegi kya",
  );
  assert.match(simple.reply, /दिल्ली/);
  assert.doesNotMatch(simple.reply, /गोरखपुर/);
  assert.equal(simple.multiple, false);
});
test("questions and complaints keep context, sensitive details take priority", () => {
  const r = analyzeComment(
    "coach indicator not working, kya kare? Pani bhi nahi hai",
  );
  assert.equal(r.intent, "Question + Complaint");
  assert.ok(r.multiple && r.reply.includes("कोच") && r.reply.includes("पेयजल"));
  assert.match(
    analyzeComment("टांडा से अकबरपुर के लिए यात्री ट्रेन कब चलेगी?").reply,
    /टांडा–अकबरपुर/,
  );
  assert.match(analyzeComment("क्या 12591 यहां रुकेगी?").reply, /ठहराव/);
  assert.doesNotMatch(analyzeComment("क्या 12591 यहां रुकेगी?").reply, /नंबर बताएं/);
  const hidden = analyzeComment("PNR ९८७६५४३२१० fake news? Delhi kab?");
  assert.equal(hidden.intent, "Privacy");
  assert.equal(hidden.evidence, false);
  assert.doesNotMatch(hidden.reply, /९८७६५|दिल्ली/);
});

test("a denied rumour is not a complaint, missing facilities and train dates remain distinct", () => {
  assert.equal(analyzeComment("यह झूठ नहीं है").tone, "Neutral");
  assert.equal(analyzeComment("लिफ्ट नहीं है").intent, "Complaint");
  assert.equal(analyzeComment("pani bhi nahi hai").intent, "Complaint");
  const water = analyzeComment("यात्री को पानी कब मिलेगा?");
  assert.match(water.reply, /पेयजल/);
  assert.doesNotMatch(water.reply, /ट्रेन/);
  assert.equal(analyzeComment("क्या बता सकते हैं ट्रेन कब चलेगी?").multiple, false);
});

test("Hinglish requests for a halt and a second line ask for train details", () => {
  const result = analyzeComment(
    "Jaunpur jaction se Mariahu railway station par thahraw hona chahiye sabhi jagah se safar karte hai log Mariahu railway station ko 2line lena chahiye tha DRM sir please",
  );
  assert.equal(result.intent, "Stoppage request");
  assert.equal(result.multiple, true);
  assert.match(result.reply, /मड़ियाहूँ.*ठहराव.*दूसरी रेल लाइन/);
  assert.match(result.reply, /नाम या नंबर/);
  assert.doesNotMatch(result.reply, /मंज़ूर|पहुंचा|अकबरपुर|क्या सुधार/);
  const numbered = analyzeComment("मड़ियाहूँ में 12591 का ठहराव चाहिए");
  assert.match(numbered.reply, /मड़ियाहूँ/);
  assert.doesNotMatch(numbered.reply, /नंबर|दूसरी रेल लाइन/);
  assert.match(analyzeComment("Malipur par thaharav chahiye").reply, /ठहराव/);
  assert.doesNotMatch(analyzeComment("Malipur par thaharav chahiye").reply, /मड़ियाहूँ/);
});

test("negation, evidence, timing and privacy take precedence over a halt request", () => {
  for (const c of ["ठहराव नहीं चाहिए", "thahraw nahi chahiye", "ठहराव कब होगा please?", "ठहराव की मंजूरी मिल गई, सबूत चाहिए"])
    assert.notEqual(analyzeComment(c).intent, "Stoppage request");
  assert.equal(analyzeComment("ठहराव चाहिए PNR 1234567890").intent, "Privacy");
  assert.equal(analyzeComment("ठहराव चाहिए पर सब झूठ है").intent, "Skepticism");
});

test("specific Hindi facility suggestions for Hinglish complaints preserve privacy", () => {
  for (const [comment, expected] of [
    ["Akbarpur lift kaam nhi kar rhi", /लिफ्ट/],
    ["Malipur ATVM band h", /एटीवीएम/],
    ["coach display nhi chal rha", /कोच इंडिकेटर/],
    ["Jafarganj me raat ko andhera hai", /रोशनी/],
    ["प्लेटफॉर्म पर शौचालय में ताला लगा है", /शौचालय/],
  ]) {
    const result = analyzeComment(comment);
    assert.equal(result.intent, "Complaint", comment);
    assert.match(result.reply, expected);
    assert.doesNotMatch(result.reply, /मंज़ूरी|कल से|ठीक कर दिया/);
  }
  assert.match(analyzeComment("Malipur me light kb lagegi").reply, /रोशनी/);
  assert.equal(analyzeComment("स्टेशन पर लिफ्ट खराब नहीं है").tone, "Neutral");
  assert.equal(analyzeComment("lift band nahi hai").tone, "Neutral");
  assert.equal(analyzeComment("ATVM band h PNR 9876543210").intent, "Privacy");
});

test("train service support in Hindi and Hinglish stays distinct from questions or denials", () => {
  for (const text of ["Bahut jaruri hai train", "Train bahut zaroori hai", "ट्रेन बहुत जरूरी है"]) {
    const result = analyzeComment(text);
    assert.equal(result.intent, "Train service support", text);
    assert.equal(result.tone, "Supportive");
    assert.match(result.reply, /ट्रेन.*समर्थन/);
    assert.doesNotMatch(result.reply, /टांडा|मंज़ूरी|क्या सुधार/);
  }
  for (const text of ["train jaruri nahi hai", "ट्रेन जरूरी है क्या?", "train jaruri hai kab chalegi", "train jaruri hai PNR 1234567890", "train me pani jaruri hai"])
    assert.notEqual(analyzeComment(text).intent, "Train service support");
});

test("a survey mentioned in the past prompts verification without asserting a result", () => {
  for (const text of ["अकबर पुर जंक्शन से बसखारी आजमगढ़ का सर्वे हुआ थ", "Akbarpur se Baskhari Azamgarh ka survey hua tha"]) {
    const info = analyzeComment(text);
    assert.equal(info.intent, "Survey report");
    assert.ok(info.evidence && !info.question);
    assert.match(info.reply, /अकबरपुर–बसखारी–आजमगढ़.*वर्ष/);
    assert.doesNotMatch(info.reply, /सर्वे हुआ|मंज़ूरी|टांडा/);
  }
  assert.notEqual(analyzeComment("सर्वे कब हुआ था?").intent, "Survey report");
  assert.notEqual(analyzeComment("सर्वे हुआ नहीं है").intent, "Survey report");
});
