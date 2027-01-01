import test from "node:test";
import assert from "node:assert/strict";
import { cloudCommand, expiry, pageSettings } from "../lib/cloud-social.ts";
import { caption } from "../lib/reply-assist.ts";

const env = {
  VERCEL: "1",
  VERCEL_ENV: "production",
  VERCEL_PROJECT_PRODUCTION_URL: "hub.vercel.app",
  ANRVS_HOSTED: "1",
  ANRVS_SOCIAL_KEY: "a".repeat(64),
  ANRVS_FACEBOOK_READS: "1",
  ANRVS_FB_USER_TOKEN: "fake-test-grant",
  ANRVS_FB_PAGE_ID: "55",
};
test("hosted Facebook only permits the configured Page, with a server-side setup credential", () => {
  const input = { action: "facebookConnectById", pageId: "55", revision: 1 };
  assert.equal(cloudCommand(input, "Admin", env).token, env.ANRVS_FB_USER_TOKEN);
  assert.ok(!JSON.stringify(pageSettings(env)).includes(env.ANRVS_FB_USER_TOKEN));
  for (const role of ["Viewer", "Reviewer", "Creator"])
    assert.equal(cloudCommand(input, role, env), null);
  for (const change of [
    { pageId: "56" },
    { token: "browser" },
    { action: "facebookFind" },
    { action: "facebookLinkProfile" },
  ])
    assert.equal(cloudCommand({ ...input, ...change }, "Admin", env), null);
  for (const change of [
    { VERCEL_ENV: "preview" },
    { ANRVS_SOCIAL_KEY: "a" },
    { ANRVS_FACEBOOK_READS: "0" },
    { ANRVS_FB_USER_TOKEN: "" },
  ])
    assert.equal(cloudCommand(input, "Admin", { ...env, ...change }), null);
  for (const action of [
    "facebookSync",
    "facebookCheck",
    "facebookComments",
    "facebookAnalytics",
    "facebookCheckBatch",
  ]) {
    assert.ok(cloudCommand({ ...input, action }, "Admin", { ...env, ANRVS_FB_USER_TOKEN: "" }));
    assert.equal(cloudCommand({ ...input, action }, "Creator", env), null);
  }
  for (const action of [
    "facebookPublishPost",
    "facebookSendReply",
    "facebookSchedulePost",
    "facebookCancelSchedule",
    "facebookFutureAction",
  ])
    assert.equal(
      cloudCommand({ ...input, action }, "Admin", { ...env, ANRVS_LOCAL_SCHEDULER: "1" }),
      null,
    );
  assert.ok(
    cloudCommand({ ...input, action: "facebookDisconnect" }, "Admin", {
      ...env,
      ANRVS_FACEBOOK_READS: "0",
    }),
  );
});
test("unknown, expired and seven-day token warnings are distinct", () => {
  const now = Date.now();
  assert.equal(expiry(null, now).label, "Expiry unknown");
  assert.equal(expiry(now, now).label, "Expired");
  assert.match(expiry(now + 7 * 86400000, now).label, /7 days/);
  assert.equal(expiry(now + 7 * 86400000 + 1, now).label, "Expiry");
});
test("caption plans keep station and draft private, reject invented text and enforce choices", async () => {
  const input = {
    action: "captionAssist",
    station: "PRIVATE-STATION",
    platform: "Instagram",
    topic: "halt",
    style: "Detailed",
  };
  const settings = { mode: "gemini", key: "test.fake.key", limit: 10 };
  let calls = 0;
  const send = (data) => async (url, init) => {
    calls++;
    assert.ok(!init.body.includes(input.station) && !init.body.includes(settings.key));
    assert.equal(init.headers["x-goog-api-key"], settings.key);
    return Response.json({
      candidates: [
        {
          finishReason: "STOP",
          content: { role: "model", parts: [{ text: JSON.stringify(data) }] },
        },
      ],
    });
  };
  const result = { focus: "detail", opening: "public", ending: "privacy" };
  assert.match(await caption(input, settings, send(result)), /ठहराव/);
  await assert.rejects(caption(input, settings, send({ ...result, extra: "approved" })), /blocked/);
  await assert.rejects(
    caption(input, settings, send({ ...result, opening: "approved" })),
    /blocked/,
  );
  await assert.rejects(caption({ ...input, body: "private" }, settings, send(result)));
  assert.equal(calls, 3);
});
