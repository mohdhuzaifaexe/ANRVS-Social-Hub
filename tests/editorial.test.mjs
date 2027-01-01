import test from "node:test";
import assert from "node:assert/strict";
import { eligible, inScope, reviewerLabel, replaceReplyText } from "../lib/editorial.ts";
import { privateReply } from "../lib/moderation.mjs";

test("review scopes ignore the calendar owner and surface suspended or demoted reviewers", () => {
  const me = { id: 1, role: "Admin", active: true };
  const desk = { me, members: [me, { id: 2, role: "Reviewer", active: true }] };
  const item = { author: 2, assignee: 1 };
  assert.ok(!eligible(desk.members[1], item));
  assert.ok(inScope(desk, item, "Unassigned"));
  assert.ok(!inScope(desk, item, "My reviews"));
  item.reviewer_id = 1;
  assert.ok(inScope(desk, item, "My reviews"));
  for (const change of [{ active: false }, { role: "Creator" }, { role: "Viewer" }]) {
    const changed = { ...desk, members: [{ ...me, ...change }] };
    assert.ok(!inScope(changed, item, "My reviews"));
    assert.ok(inScope(changed, item, "Needs reassignment"));
    assert.equal(reviewerLabel(changed, item), "Needs reassignment");
  }
});
test("only a deliberate replacement changes a nonempty draft", () => {
  const body = "कृपया सार्वजनिक सूचना का लिंक साझा करें।";
  assert.equal(replaceReplyText(" ", body, assert.fail), body);
  assert.equal(replaceReplyText(body, body, assert.fail), body);
  assert.equal(replaceReplyText("draft", body, () => false), "draft");
  assert.equal(replaceReplyText("draft", body, () => true), body);
});
test("template privacy checks include formatted digits, email and PNR labels", () => {
  for (const detail of ["९८७६५ ४३२१०", "qa @ example.org", "पी एन आर", "P.N.R."]) {
    assert.ok(privateReply("नंबर " + detail));
  }
});
