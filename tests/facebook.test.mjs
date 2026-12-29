import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { facebookAction, facebookStatus, PageError } from "../lib/facebook.ts";

const admin = { id: 5, role: "Admin" };
const token = "temporary-token-for-test";
const access = "page-token-for-test";
const input = {
  action: "facebookConnect",
  pageId: "92345678901234567",
  revision: 1,
  token,
};
const page = { id: input.pageId, name: "Samiti" };
function store() {
  const row = { revision: 1, page_id: null, secret: null };
  const events = [];
  return {
    row,
    events,
    async query(sql, values) {
      if (sql.startsWith("SELECT *")) return { rows: [row] };
      if (sql.startsWith("SELECT page_id")) {
        assert.ok(!sql.includes("secret"));
        const { secret, ...visible } = row;
        return { rows: [visible] };
      }
      if (sql.startsWith("INSERT INTO events")) events.push(values[1]);
      else if (sql.startsWith("UPDATE")) {
        row.revision++;
        if (sql.includes("secret=$3"))
          Object.assign(row, {
            page_id: values[0],
            name: values[1],
            secret: values[2],
            status: "Verified",
          });
        else if (sql.includes("secret=NULL"))
          Object.assign(row, {
            page_id: null,
            secret: null,
            status: "Disconnected",
          });
        else if (sql.includes("status=$1")) row.status = values[0];
        else row.status = "Verified";
      } else assert.fail(sql);
    },
  };
}
async function graph(path, fields, value, deadline, cursor) {
  if (path === "me") {
    assert.equal(value, access);
    return page;
  }
  assert.equal(value, token);
  if (!cursor)
    return {
      data: [],
      paging: {
        next: "https://example.invalid/never",
        cursors: { after: "abc" },
      },
    };
  assert.equal(cursor, "abc");
  return { data: [{ ...page, access_token: access }] };
}
test("admin access is checked before calling Meta", async () => {
  for (const role of ["Viewer", "Creator", "Reviewer"]) {
    for (const action of [
      "facebookFind",
      "facebookFindById",
      "facebookConnectById",
      "facebookConnect",
      "facebookCheck",
      "facebookDisconnect",
    ])
      await assert.rejects(
        facebookAction(store(), { role }, { ...input, action }, () =>
          assert.fail(),
        ),
        (e) => e.status === 403,
      );
  }
});
test("Page selection, encryption, expiry, stale changes and disconnect", async () => {
  process.env.ANRVS_SOCIAL_KEY = randomBytes(32).toString("hex");
  const db = store();
  const find = await facebookAction(
    db,
    admin,
    { ...input, action: "facebookFind" },
    graph,
  );
  assert.deepEqual(find.pages, [page]);
  await assert.rejects(
    facebookAction(db, admin, { ...input, pageId: "991" }, graph),
    /no longer/,
  );
  await assert.rejects(
    facebookAction(db, admin, input, (...args) =>
      args[0] === "me" ? { ...page, id: "55" } : graph(...args),
    ),
    /mismatch/,
  );
  assert.equal(db.row.secret, null);
  await facebookAction(db, admin, input, graph);
  assert.ok(Buffer.isBuffer(db.row.secret));
  assert.equal(db.row.secret.includes(access), false);
  assert.equal((await facebookStatus(db)).secret, undefined);
  await assert.rejects(facebookAction(db, admin, input, graph), /changed/);
  const check = () => ({
    ...input,
    action: "facebookCheck",
    revision: db.row.revision,
  });
  await facebookAction(db, admin, check(), graph);
  assert.equal(db.row.status, "Verified");
  const saved = db.row.secret;
  await facebookAction(db, admin, check(), async () => {
    throw new PageError("Temporary", 502);
  });
  assert.equal(db.row.status, "Check failed");
  await facebookAction(db, admin, check(), async () => {
    throw new PageError("Expired", 400, true);
  });
  assert.equal(db.row.status, "Reconnect");
  assert.equal(db.row.secret, saved);
  await assert.rejects(
    facebookAction(
      db,
      admin,
      { ...input, revision: db.row.revision, pageId: "321" },
      graph,
    ),
    /Disconnect/,
  );
  process.env.ANRVS_SOCIAL_KEY = randomBytes(32).toString("hex");
  await facebookAction(db, admin, check(), () => assert.fail());
  assert.equal(db.row.status, "Reconnect");
  await facebookAction(
    db,
    admin,
    { ...check(), action: "facebookDisconnect" },
    () => assert.fail(),
  );
  assert.equal(db.row.secret, null);
  assert.doesNotMatch(JSON.stringify(db.events), /token-for-test/);
});

const preview = { ...input, action: "facebookFindById" };
const confirm = { ...input, action: "facebookConnectById" };
function directGraph(path, fields, bearer) {
  if (path === "me") {
    assert.equal(fields, "id,name");
    assert.equal(bearer, access);
    return page;
  }
  assert.equal(path, page.id);
  assert.equal(fields, "id,name,access_token");
  assert.equal(bearer, token);
  return { ...page, access_token: access };
}

test("direct Page lookup skips the list, verifies twice and stores only the confirmed Page credential", async () => {
  process.env.ANRVS_SOCIAL_KEY = randomBytes(32).toString("hex");
  const db = store();
  const calls = [];
  const read = (...args) => {
    calls.push(args[0]);
    return directGraph(...args);
  };
  const result = await facebookAction(db, admin, preview, read);
  assert.deepEqual(result, { pages: [page] });
  assert.equal(db.row.secret, null);
  assert.deepEqual(db.events, []);
  const saved = await facebookAction(db, admin, confirm, read);
  assert.deepEqual(calls, [page.id, "me", page.id, "me"]);
  assert.equal(db.row.page_id, page.id);
  assert.ok(Buffer.isBuffer(db.row.secret));
  assert.equal(db.row.secret.includes(access), false);
  await facebookAction(
    db,
    admin,
    { ...input, action: "facebookCheck", revision: 2 },
    read,
  );
  assert.equal(db.row.status, "Verified");
  assert.doesNotMatch(
    JSON.stringify([saved, db.events, await facebookStatus(db)]),
    /token-for-test/,
  );
  await assert.rejects(
    facebookAction(db, admin, confirm, () => assert.fail()),
    /changed/,
  );
  await assert.rejects(
    facebookAction(db, admin, { ...confirm, revision: 3, pageId: "123" }, () =>
      assert.fail(),
    ),
    /Disconnect/,
  );
  await facebookAction(db, admin, { ...confirm, revision: 3 }, read);
  assert.equal(db.row.revision, 4);
});

test("direct preview and confirmation reject malformed IDs before contacting Meta", async () => {
  process.env.ANRVS_SOCIAL_KEY = randomBytes(32).toString("hex");
  for (const request of [preview, confirm]) {
    for (const pageId of [
      "",
      "me",
      "123/other",
      "23?fields=name",
      "1".repeat(33),
      123,
    ]) {
      await assert.rejects(
        facebookAction(store(), admin, { ...request, pageId }, () =>
          assert.fail(),
        ),
        (e) => e.name === "ZodError",
      );
    }
  }
});

test("direct lookup fails closed on a missing grant, wrong Page, token reuse or lost access", async () => {
  process.env.ANRVS_SOCIAL_KEY = randomBytes(32).toString("hex");
  const db = store();
  for (const request of [preview, confirm]) {
    for (const [read, status] of [
      [() => page, 403],
      [() => ({ ...page, access_token: token }), 403],
      [() => ({ ...page, id: "123", access_token: access }), 409],
      [() => ({ ...page, access_token: "" }), 403],
      [
        (...args) =>
          args[0] === "me" ? { ...page, id: "123" } : directGraph(...args),
        409,
      ],
    ]) {
      await assert.rejects(
        facebookAction(db, admin, request, read),
        (e) => e.status === status,
      );
    }
  }
  await facebookAction(db, admin, preview, directGraph);
  await assert.rejects(
    facebookAction(db, admin, confirm, () => {
      throw new PageError("Expired", 400);
    }),
    /Expired/,
  );
  assert.equal(db.row.secret, null);
  assert.equal(db.row.revision, 1);
  assert.deepEqual(db.events, []);
});
