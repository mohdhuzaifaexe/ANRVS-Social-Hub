import test from "node:test";
import assert from "node:assert/strict";
import { allowedRequest, hosted, neonOptions, productionHost } from "../lib/hosting.mjs";
import { config, guidance, reserveGemini, suggest } from "../lib/reply-assist.ts";
import { bootstrap, directInput, terminalError } from "../scripts/setup-cloud.mjs";

const host = "anrvs-test.vercel.app";
const env = {
  VERCEL: "1",
  VERCEL_ENV: "production",
  ANRVS_HOSTED: "1",
  VERCEL_PROJECT_PRODUCTION_URL: host,
};
const headers = { host, origin: "https://" + host, "x-forwarded-proto": "https" };

test("only the system production address accepts hosted sessions and same-origin writes", () => {
  const ok = (change = {}, options = {}, protocol = "https:") =>
    allowedRequest(new Headers({ ...headers, ...change }), protocol, true, { ...env, ...options });
  assert.ok(ok());
  assert.equal(productionHost(env), host);
  for (const change of [
    { host: "x.vercel.app" },
    { host: host + ".invalid" },
    { host: "127.0.0.1:3000" },
    { origin: "" },
    { origin: "http://" + host },
    { origin: "https://other.vercel.app" },
    { "x-forwarded-proto": "http" },
  ])
    assert.equal(ok(change), false);
  for (const option of [
    { VERCEL_ENV: "preview" },
    { VERCEL_ENV: "development" },
    { VERCEL_PROJECT_PRODUCTION_URL: "" },
    { ANRVS_HOSTED: "0" },
    { VERCEL: "" },
    { ANRVS_PREVIEW: "1" },
  ])
    assert.equal(ok({}, option), false);
  assert.equal(ok({}, {}, "http:"), false);
  for (const h of [
    "custom.com",
    "bad.vercel.app.evil",
    "https://" + host,
    "x.y.vercel.app",
    host + ":443",
  ])
    assert.equal(productionHost({ ...env, VERCEL_PROJECT_PRODUCTION_URL: h }), null);
  assert.equal(hosted({}), false);
  assert.equal(allowedRequest(new Headers(headers), "https:", false, {}), false);
  assert.ok(
    allowedRequest(
      new Headers({ host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000" }),
      "http:",
      true,
      {},
    ),
  );
});

test("bootstrap and runtime require separate direct and pooled Neon endpoints with verified TLS", () => {
  const address = "ep-test-123.region.aws.neon.tech";
  const url =
    "postgresql://" +
    encodeURIComponent("fake") +
    "@" +
    address +
    "/neondb?sslmode=require&channel_binding=require";
  const direct = url.replace("fake@", "user:" + encodeURIComponent("dummy@:/") + "@");
  const pooled = direct.replace("123.", "123-pooler.");
  assert.equal(neonOptions(direct, false).password, "dummy@:/");
  assert.equal(neonOptions(pooled, true).ssl.rejectUnauthorized, true);
  assert.equal(neonOptions(pooled, true).enableChannelBinding, true);
  assert.equal(neonOptions(pooled, false), null);
  for (const malformed of [
    url,
    direct,
    "",
    pooled.replace("require", "disable"),
    pooled + "&host=localhost",
    pooled + "&sslmode=disable",
    pooled.replace(".tech", ".tech.invalid"),
    pooled.replace("postgresql", "http"),
  ])
    assert.equal(neonOptions(malformed, true), null);
});

test("cloud setup rolls back before installing into an unrelated database", async () => {
  const queries = [];
  await assert.rejects(
    bootstrap({
      async query(sql) {
        queries.push(sql);
        return { rows: [{ tablename: "external" }] };
      },
    }),
    /empty database/,
  );
  assert.equal(queries.at(-1), "ROLLBACK");
  assert.ok(!queries.join(" ").includes("CREATE TABLE"));
});

const cloud = {
  ...env,
  ANRVS_REPLY_PROVIDER: "gemini",
  ANRVS_GEMINI_FREE_ONLY: "1",
  ANRVS_GEMINI_DAILY_LIMIT: "10",
  GEMINI_API_KEY: "dummy".repeat(7),
};
const plan = {
  station: "Tanda",
  topic: "Passenger service",
  need: "timing",
  evidence: "survey",
  reference: "Private RTI",
  style: "Detailed",
};
const guide = guidance(plan);
const candidate = {
  finishReason: "STOP",
  content: { role: "model", parts: [{ text: JSON.stringify(guide.example) }] },
};

test("Gemini stays off without a confirmed free project, explicit cap and production flags", () => {
  for (const key of Object.keys(cloud)) assert.equal(config({ ...cloud, [key]: "" }), null);
  for (const limit of ["0", "00", "1.5", "101", "-1", "5 "])
    assert.equal(config({ ...cloud, ANRVS_GEMINI_DAILY_LIMIT: limit }), null);
  assert.equal(config({ ...cloud, VERCEL_ENV: "preview" }), null);
  assert.equal(config({ ...cloud, ANRVS_REPLY_PROVIDER: "ollama" }), null);
  assert.equal(config(cloud).limit, 10);
});

test("Gemini sees four categories only and the server renders reviewed Hindi", async () => {
  let sent;
  const result = await suggest(plan, config(cloud), async (url, init) => {
    sent = { url, ...init };
    return Response.json({ candidates: [candidate] });
  });
  assert.equal(
    sent.url,
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent",
  );
  assert.equal(sent.method, "POST");
  assert.equal(sent.headers["x-goog-api-key"], cloud.GEMINI_API_KEY);
  assert.equal(sent.redirect, "error");
  assert.doesNotMatch(sent.body, /Tanda|Private RTI|dummy/);
  const packet = JSON.parse(sent.body);
  assert.deepEqual(packet.generationConfig.responseJsonSchema, guide.schema);
  assert.ok(
    packet.contents[0].parts[0].text.endsWith(
      JSON.stringify({
        topic: plan.topic,
        style: plan.style,
        need: plan.need,
        evidence: plan.evidence,
      }),
    ),
  );
  assert.deepEqual(result, guide.render(guide.example));
});

test("Gemini rejects invented facts, incomplete output and quota failures without retry", async () => {
  for (const response of [
    Response.json({ candidates: [candidate, candidate] }),
    Response.json({ candidates: [{ ...candidate, finishReason: "MAX_TOKENS" }] }),
    Response.json({
      candidates: [
        {
          ...candidate,
          content: {
            role: "model",
            parts: [{ text: JSON.stringify({ ...guide.example, answer: "Approved" }) }],
          },
        },
      ],
    }),
    Response.json({ error: "sensitive upstream message" }, { status: 429 }),
    new Response("x".repeat(16385)),
  ]) {
    let attempts = 0;
    await assert.rejects(
      suggest(plan, config(cloud), async () => {
        attempts++;
        return response;
      }),
      (e) => e.status === (response.status === 429 ? 429 : 502) && !e.message.includes("sensitive"),
    );
    assert.equal(attempts, 1);
  }
});

test("one shared daily reservation precedes every remote call", async () => {
  const client = {
    query(sql, args) {
      assert.match(sql, /ON CONFLICT\(day\).*UPDATE/);
      assert.deepEqual(args, ["2027-01-01", 2]);
      return { rowCount: 1, rows: [{ calls: 2 }] };
    },
  };
  assert.equal(await reserveGemini(client, 2, "2027-01-01"), 0);
  await assert.rejects(
    reserveGemini({ query: async () => ({ rowCount: 0 }) }, 2, "2027-01-01"),
    (e) => e.status === 429,
  );
});

test("setup handles one direct URL, quoted psql and env copies without running commands", () => {
  const raw = "postgresql://user:" + encodeURIComponent("fake:@/") +
    "@ep-test-123.region.aws.neon.tech/neondb?sslmode=require&channel_binding=require";
  const expected = neonOptions(raw, false);
  assert.ok(expected);
  for (const text of [raw, "  " + raw + "\r\n", "'" + raw + "'", "psql '" + raw + "'",
    'DATABASE_URL="' + raw + '"', "DATABASE_URL_UNPOOLED=" + raw])
    assert.deepEqual(directInput(text), {options: expected});
  for (const [text, pattern] of [
    ["\u0016", /too short/],
    [raw.replace("123.", "123-pooler."), /Pooled/],
    [raw.split("?")[0], /TLS/],
    [raw.replace("require", "disable"), /TLS/],
    [raw.replace(/user:.*@/, "user:***@"), /masked/],
    [raw + "&host=localhost", /options/],
    [raw + "&sslmode=disable", /duplicate/],
    [raw.replace(".tech", ".tech.invalid"), /host/],
    ["psql '" + raw + "' -c test", /plain/],
    ["DATABASE_URL=" + raw + "\nOTHER=value", /one connection/],
  ]) {
    const result = directInput(text);
    assert.equal(result.options, undefined);
    assert.match(result.error, pattern);
    assert.doesNotMatch(result.error, /fake|ep-test|user:|neondb/);
  }
});

test("setup checks the terminal before asking for any credentials", () => {
  assert.equal(terminalError({},true),"");
  assert.match(terminalError({},false),/redirected/);
  for(const env of [{CI:"1"},{VERCEL:"1"}]) assert.match(terminalError(env,true), /CI or VERCEL/);
});
