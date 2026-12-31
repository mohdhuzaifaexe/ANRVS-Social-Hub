import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cropBox,
  newPlatformPlan,
  reviewIssue,
  planFor,
  altDelivery,
} from "../lib/image-plan.ts";
import { canReopenPost } from "../lib/desk.ts";

test("the crop uses integer pixels, edges and the same ratio on both axes", () => {
  const m = { width: 1001, height: 720 };
  assert.deepEqual(cropBox(m), { left: 0, top: 0, ...m });
  assert.deepEqual(cropBox(m, { shape: "4:5", x: 100, y: 50 }), {
    width: 576,
    height: 720,
    left: 425,
    top: 0,
  });
  assert.deepEqual(cropBox(m, { shape: "16:9", x: 0, y: 100 }), {
    width: 992,
    height: 558,
    left: 0,
    top: 162,
  });
  for (const shape of ["1:1", "4:5", "16:9"]) {
    for (const p of [0, 17, 50, 86, 100]) {
      const b = cropBox(m, { shape, x: p, y: p });
      assert.ok(
        b.left >= 0 &&
          b.top >= 0 &&
          b.left + b.width <= m.width &&
          b.top + b.height <= m.height,
      );
    }
  }
});
test("rights and credit reset between platforms while alt and revision stay with the photo", () => {
  const m = { id: 4, alt: "Library", revision: 3 };
  const before = {
    4: {
      revision: 3,
      alt: "Description",
      rights: "Credit required",
      credit: "Photo by Team",
    },
  };
  const next = newPlatformPlan([m], before);
  assert.equal(next[4].rights, "Pending");
  assert.equal(next[4].credit, "");
  assert.equal(next[4].alt, "Description");
  next[4].alt = "Other platform";
  assert.equal(before[4].alt, "Description");
  assert.deepEqual(planFor([], before), {});
  assert.match(reviewIssue(next[4], "Hello"), /right/);
  assert.match(reviewIssue({ ...before[4], credit: " " }, "Hello"), /credit/);
  assert.match(reviewIssue(before[4], "Hello"), /caption/);
  assert.equal(reviewIssue(before[4], "Hello\nPhoto by Team"), "");
  assert.match(altDelivery("Facebook"), /stays in the Hub/);
  assert.match(altDelivery("Instagram"), /manually/);
});
test("only the writer can reopen an approved unpublished platform version", () => {
  const actor = { role: "Creator", id: 3 };
  for (const platform of ["Facebook", "Instagram", "X"]) {
    const item = { platform, kind: "Post", state: "Approved", author: 3 };
    assert.ok(canReopenPost(item, actor));
    for (const fields of [
      { author: 4 },
      { state: "Shared" },
      { schedule_status: "Scheduled" },
      { permalink: "recorded" },
      { facebook_delivery: "Unconfirmed" },
    ])
      assert.equal(canReopenPost({ ...item, ...fields }, actor), false);
    assert.equal(canReopenPost(item, { ...actor, role: "Viewer" }), false);
  }
});
