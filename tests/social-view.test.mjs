import test from "node:test";
import assert from "node:assert/strict";
import { conversations, instagramStats, reportFor, canDraftIG } from "../lib/social-view.ts";
import { assistRequest } from "../lib/reply-assist.ts";
const date = "2027-01-01T18:30:00.000Z";
const sample = {
  id: "800",
  caption: "DO_NOT_EXPORT",
  thumb: "SECRET_THUMB",
  type: "IMAGE",
  likes: 0,
  reported: 12,
  date,
  comments: [{ id: "900", text: "Same text", date }],
};
const ig = { account: { id: "700" }, media: [sample] };

test("combined inbox separates equal words and IDs and suppresses ignored, own and hidden comments", () => {
  const row = {
    key: "700:800:900",
    analysis: {},
    post: { text: "Facebook" },
    comment: { id: "900", text: "Same text", created: "2027-01-02T10:00:00Z" },
  };
  const list = conversations(
    [
      row,
      { ...row, ignored: true },
      { ...row, comment: { ...row.comment, own: "Page" } },
      { ...row, comment: { ...row.comment, hidden: true } },
    ],
    ig,
  );
  assert.deepEqual(
    list.map((r) => r.key),
    ["fb:700:800:900", "ig:700:800:900"],
  );
  assert.equal(list[1].facebookKey, undefined);
  assert.equal(list[1].review, false);
  assert.ok(
    !JSON.stringify(conversations([{ ...row, reason: "private" }], null)).includes("Same text"),
  );
  for (const text of [
    "",
    "[Private details or link hidden]",
    "x".repeat(500),
    "PNR 1234567890",
    "free money",
  ])
    assert.equal(canDraftIG(text), false);
});
test("Instagram report omits content, keeps missing counts distinct from zero and respects IST", () => {
  const report = reportFor({
    mode: "live",
    snapshot: {
      ...ig,
      media: [
        sample,
        {
          ...sample,
          type: "VIDEO",
          date: "2026-12-26T18:29:59Z",
          likes: null,
          reported: null,
          comments: [],
        },
        { ...sample, date: "2026-12-26T18:30:00Z", likes: null, reported: 0, comments: null },
      ],
    },
  });
  for (const text of ["DO_NOT_EXPORT", "SECRET_THUMB", "Same text", "900"])
    assert.ok(!JSON.stringify(report).includes(text));
  const week = instagramStats(report.media, 7, Date.parse(date));
  assert.equal(week.count, 2);
  assert.deepEqual(week.imported, { sum: 1, known: 1 });
  assert.deepEqual(week.likes, { sum: 0, known: 1 });
  assert.deepEqual(week.reported, { sum: 12, known: 2 });
  const month = instagramStats(report.media, 28, Date.parse(date));
  assert.equal(month.count, 3);
  assert.deepEqual(month.formats[1].likes, { sum: null, known: 0 });
  assert.equal(instagramStats([], 0, Date.parse(date)).imported.sum, null);
});
test("Instagram assistance accepts only a bounded reference, never client-supplied context", () => {
  const input = {
    action: "replyAssist",
    mode: "gemini",
    station: "Tanda",
    platform: "Instagram",
    style: "Short",
    incoming: "Train kab chalegi?",
    instagram: { revision: 4, key: "ig:700:800:900" },
  };
  assert.ok(assistRequest.safeParse(input).success);
  for (const extra of [
    { revision: 0 },
    { key: "fb:700:800:900" },
    { key: "ig:700:800:1?bad" },
    { caption: "forged" },
    { token: "test" },
  ])
    assert.ok(
      !assistRequest.safeParse({ ...input, instagram: { ...input.instagram, ...extra } }).success,
    );
});
