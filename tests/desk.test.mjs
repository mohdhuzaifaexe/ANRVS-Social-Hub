import test from "node:test";
import assert from "node:assert/strict";
import { random, hashPassword, matches } from "../lib/password.mjs";
import { idea, suggest, stations } from "../lib/desk.ts";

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
