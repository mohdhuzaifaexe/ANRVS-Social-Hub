import test from "node:test";
import assert from "node:assert/strict";
import nextConfig from "../next.config.mjs";

test("only local preview hides the idle development indicator", (t) => {
  const previous = process.env.ANRVS_PREVIEW;
  t.after(() => {
    if (previous === undefined) delete process.env.ANRVS_PREVIEW;
    else process.env.ANRVS_PREVIEW = previous;
  });
  delete process.env.ANRVS_PREVIEW;
  assert.equal(nextConfig().devIndicators, undefined);
  process.env.ANRVS_PREVIEW = "0";
  assert.equal(nextConfig().devIndicators, undefined);
  process.env.ANRVS_PREVIEW = "1";
  assert.equal(nextConfig().devIndicators, false);
});
