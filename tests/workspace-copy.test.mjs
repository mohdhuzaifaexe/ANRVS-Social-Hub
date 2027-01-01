import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { randomBytes } from "node:crypto";
import { bootstrap } from "../scripts/setup-cloud.mjs";
import {
  capture,
  destination,
  planId,
  protect,
  rehearse,
  unlock,
} from "../scripts/workspace-copy.mjs";

test("backups authenticate metadata, contents and passphrase", () => {
  const key = "test-only-" + randomBytes(12).toString("hex");
  const bytes = protect({ version: 1, source: "cloud", data: {}, note: "secret note" }, key);
  assert.ok(!bytes.includes("secret note"));
  bytes[40] ^= 1;
  assert.throws(() => unlock(bytes, key), /Authentication/);
  assert.throws(() => protect({}, "short"), /16 characters/);
  assert.notEqual(planId({ a: 1 }, "a"), planId({ a: 1 }, "b"));
});

// Create only randomly named databases on an explicitly selected disposable loopback cluster.
const url = process.env.ANRVS_COPY_TEST_DB;
test("workspace migration, cloud backup and isolated restore", { skip: !url }, async () => {
  const u = new URL(url);
  assert.equal(u.hostname, "127.0.0.1");
  assert.equal(u.pathname, "/postgres");
  const root = new pg.Client({ connectionString: url });
  await root.connect();
  const created = [];
  const clients = [];
  try {
    for (let i = 0; i < 3; i++) {
      const name = "hub_test_" + randomBytes(10).toString("hex");
      await root.query("CREATE DATABASE " + name);
      created.push(name);
      const database = new URL(url);
      database.pathname = "/" + name;
      const c = new pg.Client({ connectionString: database.href });
      clients.push(c);
      await c.connect();
      await bootstrap(c);
    }
    const [source, target, recovery] = clients;
    await source.query(`
    INSERT INTO members(name,role,secret,recovery_hash) VALUES('staff','Creator','dont-copy','dont-copy');
    INSERT INTO sessions(token,member) VALUES('dont-copy',2);
    INSERT INTO station_log(topic,revision,station,author,actor,kind,title,status,notes,evidence,reference,source,document_date)
      VALUES('rail',1,'Tanda',1,2,'Demand','टांडा','Proposed','team notes','None','','','2026-12-31');
    INSERT INTO station_proof(topic,revision,issuer,page_ref,excerpt,claim_type,issue_owner,original_post,correction_url,resolution_proof) VALUES('rail',1,'','','','',2,'','','');
    INSERT INTO items(kind,station,platform,title,body,category,author,version_group) VALUES('Post','Tanda','Facebook','Sample','यात्रा','Demand',1,1),('Post','Tanda','Instagram','Sample','text','Demand',2,1);
    INSERT INTO media(uploader,filename,caption,alt,format,width,height,bytes,original_hash,image_hash,image,thumbnail) VALUES(1,'foo.png','','','png',1,2,3,'test','test',decode('00ff11','hex'),decode('ef','hex'));
    INSERT INTO item_media(item,media_id,position) VALUES(1,1,1);
    INSERT INTO campaigns(name,starts,ends) VALUES('Winter','2026-12-31','2027-01-31');
    INSERT INTO post_plans VALUES(1,1,2,now());
    INSERT INTO events(actor,item,action) VALUES(2,2,'created');
    INSERT INTO tracker_links VALUES('tracker','01','rail','{"example": "हिंदी"}',true);
    INSERT INTO facebook_schedules(item,actor,page_id,revision,due,signature,images,status) VALUES(1,1,'12',1,now(),'dont-copy','{}','Scheduled');
    `);
    await assert.rejects(capture(source, "local"), /scheduled/);
    await source.query("UPDATE facebook_schedules SET status='Cancelled'");
    await target.query(
      "INSERT INTO events(actor,action) VALUES(1,'changed password'); INSERT INTO gemini_daily_usage VALUES('2027-01-01',4)",
    );
    const owner = (await target.query("SELECT secret FROM members")).rows[0].secret;
    const snapshot = await capture(source, "local");
    assert.ok(!JSON.stringify(snapshot).includes("dont-copy"));
    const seeds = await rehearse(source, snapshot);
    assert.equal((await source.query("SELECT count(*) FROM items")).rows[0].count, "2");
    await destination(target, snapshot, seeds);
    assert.equal((await target.query("SELECT count(*) FROM items")).rows[0].count, "0");
    const invalid = structuredClone(snapshot);
    invalid.data.item_media = ['{"item":99,"media_id":1,"position":1}'];
    await assert.rejects(destination(target, invalid, seeds, true));
    assert.equal((await target.query("SELECT count(*) FROM members")).rows[0].count, "1");
    await destination(target, snapshot, seeds, true);
    await assert.rejects(destination(target, snapshot, seeds, true), /already in use/);
    const team = (await target.query("SELECT * FROM members ORDER BY id")).rows;
    assert.equal(team[0].secret, owner);
    assert.equal(team[1].active, false);
    assert.equal(team[1].role, "Viewer");
    assert.equal((await target.query("SELECT * FROM facebook_schedules")).rowCount, 0);
    assert.equal((await target.query("SELECT * FROM sessions")).rowCount, 0);
    const backup = await capture(target, "cloud");
    assert.equal(backup.data.gemini_daily_usage.length, 1);
    const key = randomBytes(24).toString("hex");
    const bytes = protect(backup, key);
    assert.throws(() => unlock(bytes, key + "wrong"), /Authentication/);
    const copy = unlock(bytes, key);
    assert.deepEqual(copy, backup);
    const verified = await rehearse(source, copy);
    await destination(recovery, copy, verified, true);
    const restored = await capture(recovery, "cloud");
    assert.equal(restored.data.events.length, backup.data.events.length + 1);
    for (const t in backup.data)
      if (t !== "events") assert.deepEqual(restored.data[t], backup.data[t]);
    assert.equal(
      (
        await recovery.query(
          "INSERT INTO members(name,role,secret) VALUES('new','Reviewer','unused') RETURNING id",
        )
      ).rows[0].id,
      3,
    );
    assert.equal(
      (await source.query("SELECT 1 FROM pg_namespace WHERE nspname LIKE 'anrvs_drill_%'"))
        .rowCount,
      0,
    );
  } finally {
    for (const c of clients) await c.end();
    for (const name of created) await root.query("DROP DATABASE " + name);
    await root.end();
  }
});
