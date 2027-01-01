import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync, mkdirSync, writeFileSync, rmSync, linkSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {sessionOptions} from "../lib/session.mjs";
import {backupCheck, checkStopped, tree, compare} from "../scripts/backup.mjs";

function fixture(t) {
  const base = mkdtempSync(join(tmpdir(),"hub-test-"));
  t.after(() => rmSync(base,{recursive:true,force:true}));
  const db = join(base,"pgdata");
  mkdirSync(join(db,"global"),{recursive:true});
  mkdirSync(join(db,"pg_tblspc"));
  writeFileSync(join(db,"PG_VERSION"),"18");
  writeFileSync(join(db,"global","pg_control"),"example");
  return {base,db};
}
test("sessions use strict, HTTP-only cookies for 12 hours and Secure over HTTPS", () => {
  assert.deepEqual(sessionOptions("https:"),{
    sameSite:"strict",secure:true,httpOnly:true,path:"/",maxAge:43200,
  });
  assert.equal(sessionOptions("http:").secure,false);
});
test("offline drills reject running clusters, external tablespaces and arbitrary paths",async t=>{
  const {base,db} = fixture(t);
  checkStopped(db);
  await assert.rejects(backupCheck(base,"unused","../pgdata"),/backup ID/);
  writeFileSync(join(db,"postmaster.pid"),"fixture");
  await assert.rejects(backupCheck(base,"unused"),/stopped/);
  rmSync(join(db,"postmaster.pid"));
  mkdirSync(join(db,"pg_tblspc","external"));
  assert.throws(()=>checkStopped(db),/tablespaces/);
});
test("copied bytes and paths match, changes and hard links are rejected",async t=>{
  const {base,db} = fixture(t);
  const dest=join(base,"copy");
  const original=await tree(db,dest);
  assert.deepEqual(original,await tree(dest));
  writeFileSync(join(dest,"PG_VERSION"),"19");
  assert.notEqual(original.sha256,(await tree(dest)).sha256);
  assert.deepEqual(original,await tree(db));
  linkSync(join(db,"PG_VERSION"),join(db,"linked"));
  await assert.rejects(tree(db),/Links/);
});
test("restore comparisons flag changed and missing counts",()=>{
  const missing=compare({},{});
  const counts=Object.fromEntries(missing.map(k=>[k,0]));
  assert.deepEqual(compare(counts,counts),[]);
  const actual={...counts,drafts:3};
  delete actual.media;
  assert.deepEqual(compare(counts,actual).sort(),["drafts","media"]);
});

test("new manifests compare each installed module and legacy counts remain readable", () => {
  const base = Object.fromEntries(compare({}, {}).map(key => [key, 0]));
  const names = ["item_sources", "source_decisions", "campaign_stations", "campaign_topics", "campaign_comments", "reply_templates",
    "station_proof", "tracker_links", "tracker_batches",
    "instagram_connection", "x_connection", "reply_assist_usage"];
  const full = {...base, ...Object.fromEntries(names.map(name => [name, 1]))};
  assert.deepEqual(compare(base, full, 1), []);
  assert.deepEqual(compare(full, full), []);
  for (const name of names) {
    const partial = {...full};
    delete partial[name];
    assert.deepEqual(compare(full, partial), [name]);
    assert.deepEqual(compare(partial, full), [name]);
    assert.deepEqual(compare(full, {...full, [name]: 0}), [name]);
  }
});
