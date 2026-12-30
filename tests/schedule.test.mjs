import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomBytes, createHash } from "node:crypto";
import pg from "pg";
import {
  scheduleInstant,
  manageSchedule,
  dispatchNext,
  sealPageToken,
  publishFacebookPost,
} from "../lib/facebook.ts";
import { canReopenFacebookPost, canAdapt } from "../lib/desk.ts";
import { canPlan } from "../lib/calendar.ts";

const admin = { id: 1, role: "Admin", name: "local" };
const request = {
  action: "facebookSchedulePost",
  id: 1,
  revision: 1,
  confirmed: true,
  pageId: "777",
  pageRevision: 1,
  images: [],
  at: "2027-01-01T00:00",
};
test("IST midnight, invalid dates and local scheduling boundaries", () => {
  const now = Date.parse("2026-12-31T18:29:00Z");
  assert.equal(
    scheduleInstant(request.at, now).toISOString(),
    "2026-12-31T18:30:00.000Z",
  );
  for (const date of [
    "2026-12-31T23:59",
    "2027-02-29T00:00",
    "2027-01-01T00:00Z",
    "2027-04-02T01:30",
    "2027-01-01T24:00",
  ])
    assert.throws(() => scheduleInstant(date, now));
});
test("a schedule needs explicit admin confirmation and no client payload overrides", async () => {
  const c = {
    query() {
      assert.fail("Unexpected database access");
    },
  };
  for (const role of ["Reviewer", "Creator", "Viewer"])
    await assert.rejects(
      manageSchedule(c, { ...admin, role }, request),
      (e) => e.status === 403,
    );
  for (const patch of [
    { confirmed: false },
    { body: "unapproved" },
    { at: "2026-12-31" },
    { images: [1, 2, 3, 4, 5] },
    { action: "facebookCancelSchedule" },
  ])
    await assert.rejects(
      manageSchedule(c, admin, { ...request, ...patch }),
      (e) => e.status === 400,
    );
});
test("active schedules lock plan, approval and version controls", () => {
  const item = {
    state: "Approved",
    kind: "Post",
    platform: "Facebook",
    author: 1,
    schedule_status: "Scheduled",
  };
  assert.equal(canReopenFacebookPost(item, admin), false);
  assert.equal(canPlan(admin, item), false);
  assert.equal(canAdapt(item, admin), false);
});

const connectionString = process.env.DATABASE_URL;
test(
  "scheduled publishing with disposable PostgreSQL and simulated Meta",
  {
    skip:
      !connectionString ||
      !process.env.TEST_ADMIN_PASSWORD ||
      !process.env.HUB_URL,
  },
  async (t) => {
    assert.match(
      new URL(connectionString).hostname,
      /^(127\.0\.0\.1|localhost)$/,
    );
    const schema = "scheduler_" + randomBytes(8).toString("hex");
    const a = new pg.Client({ connectionString }),
      b = new pg.Client({ connectionString });
    await a.connect();
    await b.connect();
    await a.query("CREATE SCHEMA " + schema);
    t.after(async () => {
      await b.end();
      await a.query("ROLLBACK");
      await a.query("DROP SCHEMA " + schema + " CASCADE");
      await a.end();
    });
    for (const client of [a, b])
      await client.query("SET search_path TO " + schema);
    await a.query(
      await readFile(new URL("../scripts/schema.sql", import.meta.url), "utf8"),
    );
    process.env.ANRVS_LOCAL_SCHEDULER = "1";
    process.env.ANRVS_SOCIAL_KEY = randomBytes(32).toString("hex");
    await a.query(
      "INSERT INTO members(name,role,secret) VALUES('local','Admin','-')",
    );
    await a.query(
      "UPDATE facebook_connection SET page_id='777',name='Samiti',secret=$1,status='Verified',post_grant=true",
      [sealPageToken("777", "private-key-for-test")],
    );
    const read = async () => ({ id: "777", name: "Samiti" });
    const row = async (sql, values = []) =>
      (await a.query(sql, values)).rows[0];
    const state = (id) =>
      row(
        "SELECT s.status,s.note,i.state,i.facebook_delivery,i.permalink FROM facebook_schedules s JOIN items i ON i.id=s.item WHERE s.item=$1 ORDER BY s.id DESC",
        [id],
      );
    const real = Date.now;
    const at = (ms) => new Date(ms + 330 * 60000).toISOString().slice(0, 16);
    let seq = 0;
    async function create(minutes = 0, images = [], caption = "टांडा " + ++seq) {
      const { id } = await row(
        "INSERT INTO items(kind,station,platform,title,body,category,author,state) VALUES('Post','Tanda','Facebook','Internal',$1,'Question',1,'Approved') RETURNING id",
        [caption],
      );
      for (const [n, image] of images.entries())
        await a.query("INSERT INTO item_media VALUES($1,$2,$3)", [
          id,
          image,
          n + 1,
        ]);
      const pageRevision = (
        await row("SELECT revision FROM facebook_connection")
      ).revision;
      const input = {
        ...request,
        id,
        images,
        pageRevision,
        at: at(real() + minutes * 60000),
      };
      // Issue consent as if the clock was earlier. Dispatch uses real Postgres time.
      Date.now = () => real() - 3600000;
      try {
        await a.query("BEGIN");
        await manageSchedule(a, admin, input);
        await a.query("COMMIT");
      } catch (e) {
        await a.query("ROLLBACK");
        throw e;
      } finally {
        Date.now = real;
      }
      return input;
    }
    const noCalls = [];
    const unexpected = async () => {
      noCalls.push(1);
      throw Error("Unexpected Graph call");
    };
    await t.test(
      "no early write, manual bypass or duplicate, cancellation survives restart",
      async () => {
        const future = await create(20, [], "Same post");
        await assert.rejects(create(30, [], "Same post"), /identical/);
        assert.equal(await dispatchNext(b, unexpected, unexpected), false);
        const { at: ignore, ...direct } = future;
        await assert.rejects(
          publishFacebookPost(
            a,
            admin,
            { ...direct, action: "facebookPublishPost", revision: 2 },
            async () => admin,
            unexpected,
            unexpected,
          ),
          /scheduled/,
        );
        const cancel = {
          action: "facebookCancelSchedule",
          confirmed: true,
          id: future.id,
          revision: 2,
        };
        await assert.rejects(
          manageSchedule(a, admin, { ...cancel, revision: 1 }),
          (e) => e.status === 409,
        );
        await manageSchedule(a, admin, cancel);
        assert.equal((await state(future.id)).status, "Cancelled");
        assert.ok(
          await row("SELECT due FROM post_plans WHERE item=$1", [future.id]),
        );
      },
    );
    await t.test(
      "two workers deliver one ordered multi-photo post after analytics refresh",
      async () => {
        for (const value of ["photo1", "photo2"]) {
          const hash = createHash("sha256").update(value).digest("hex");
          await a.query(
            "INSERT INTO media(uploader,filename,caption,alt,format,width,height,bytes,original_hash,image_hash,image,thumbnail) VALUES(1,'x','','','jpeg',1,1,6,$1,$1,$2,$2)",
            [hash, Buffer.from(value)],
          );
        }
        const input = await create(0, [2, 1], "स्वीकृत");
        await a.query("UPDATE facebook_connection SET revision=revision+1");
        const photos = [],
          posts = [];
        const send = async (url, { body }) => {
          if (url.endsWith("/photos")) {
            photos.push([
              body.get("published"),
              await body.get("source").text(),
            ]);
            return Response.json({ id: String(900 + photos.length) });
          }
          posts.push([
            body.get("message"),
            body.get("attached_media[0]"),
            body.get("attached_media[1]"),
          ]);
          return Response.json({ id: "777_321" });
        };
        await Promise.all([
          dispatchNext(a, read, send),
          dispatchNext(b, read, send),
        ]);
        assert.deepEqual(photos, [
          ["false", "photo2"],
          ["false", "photo1"],
        ]);
        assert.deepEqual(posts, [
          ["स्वीकृत", '{"media_fbid":"901"}', '{"media_fbid":"902"}'],
        ]);
        const result = await state(input.id);
        assert.equal(result.status, "Published");
        assert.equal(result.state, "Shared");
        assert.match(result.permalink, /777\/posts\/321$/);
      },
    );
    await t.test(
      "late, edited, suspended and reconnected jobs fail before Graph",
      async () => {
        for (const sql of [
          "",
          "UPDATE items SET body='changed' WHERE id=$1",
          "UPDATE members SET active=false",
          "UPDATE facebook_connection SET secret=$1",
        ]) {
          const input = await create(sql ? 0 : -6);
          if (sql)
            await a.query(
              sql,
              sql.includes("secret")
                ? [sealPageToken("777", "replacement")]
                : sql.includes("items")
                  ? [input.id]
                  : [],
            );
          await dispatchNext(a, unexpected, unexpected);
          assert.equal((await state(input.id)).status, "Failed");
          await a.query("UPDATE members SET active=true");
        }
        assert.deepEqual(noCalls, []);
      },
    );
    await t.test(
      "rejection fails, uncertain receipt blocks restart and direct retry",
      async () => {
        for (const lost of [false, true]) {
          const input = await create();
          let calls = 0;
          const send = async () => {
            calls++;
            if (lost) throw Error("connection lost");
            return Response.json({ error: { code: 200 } }, { status: 403 });
          };
          await dispatchNext(a, read, send);
          assert.equal(
            (await state(input.id)).status,
            lost ? "Unconfirmed" : "Failed",
          );
          assert.equal(await dispatchNext(b, read, send), false);
          if (lost)
            await assert.rejects(
              manageSchedule(a, admin, {
                ...input,
                revision: 3,
                at: at(real() + 600000),
              }),
              (e) => e.status === 409,
            );
          assert.equal(calls, 1);
        }
      },
    );
  },
);
