// Logical content copy for a dedicated Hub. Never accept table names or SQL from a backup.
import { readFile } from "node:fs/promises";
import { randomBytes, createCipheriv, createDecipheriv, scryptSync, createHash } from "node:crypto";
import { cloudTables } from "../lib/hosting.mjs";
import { hashPassword, random } from "../lib/password.mjs";

const columns = {
  members: "id,name",
  stations: "station,position,name,hindi,code,revision",
  station_log:
    "topic,revision,station,author,actor,updated,kind,title,status,notes,evidence,reference,source,document_date,follow_up,source_checked,tracker",
  station_proof:
    "topic,revision,issuer,page_ref,excerpt,claim_type,issue_owner,original_post,correction_url,resolution_proof,reviewer,reviewed_at",
  tracker_links: "source_system,external_id,topic,payload,active",
  tracker_batches: "id,actor,created_at,entries,rolled_back_at,rolled_back_by",
  campaigns: "id,name,goal,starts,ends,revision",
  campaign_stations: "campaign,station",
  campaign_topics: "campaign,topic,linked_revision",
  campaign_comments: "campaign,page_id,post_id,comment_id",
  media:
    "id,station,uploader,filename,caption,alt,format,width,height,bytes,uploaded,revision,original_hash,image_hash,image,thumbnail,crop_of,crop_rect",
  items:
    "id,kind,station,platform,title,incoming,body,category,source,author,state,note,revision,permalink,updated,version_group,facebook_comment,facebook_delivery,facebook_reply_id,facebook_post_id,comment_blocked,reviewer_id",
  item_media: "item,media_id,position,version_alt,rights,credit",
  post_plans: "item,campaign,assignee,due",
  reply_templates: "id,topic,body,revision,updated_by",
  item_sources: "item,topic,revision",
  source_decisions: "item,topic,revision,actor,checked_at,correction",
  facebook_moderation: "page_id,post_id,comment_id,version,actor,action,reason,happened",
  events: "id,actor,item,action,happened",
  gemini_daily_usage: "day,calls",
};
const sequences = {
  members: "id",
  stations: "position",
  items: "id",
  campaigns: "id",
  media: "id",
  reply_templates: "id",
  events: "id",
};
const marker = "imported workspace content";
export class CopyIssue extends Error {}
const check = (ok, msg) => {
  if (!ok) throw new CopyIssue(msg);
};
const maxBytes = 96 * 1024 * 1024;
const magic = Buffer.from("ANRVS45:");
function derive(password, salt) {
  check(
    typeof password === "string" && password.trim().length >= 16,
    "Use at least 16 characters for the private backup passphrase.",
  );
  return scryptSync(password, salt, 32, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 });
}
export function protect(snapshot, password) {
  const salt = randomBytes(16),
    iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", derive(password, salt), iv);
  cipher.setAAD(magic);
  const bytes = Buffer.from(JSON.stringify(snapshot));
  check(bytes.length <= maxBytes, "Content exceeds the 96 MiB encoded pilot limit.");
  return Buffer.concat([
    magic,
    salt,
    iv,
    cipher.update(bytes),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
}
export function unlock(bytes, password) {
  check(
    bytes.length > 52 && bytes.length <= maxBytes + 52 && bytes.subarray(0, 8).equals(magic),
    "Invalid backup file.",
  );
  const cipher = createDecipheriv(
    "aes-256-gcm",
    derive(password, bytes.subarray(8, 24)),
    bytes.subarray(24, 36),
  );
  cipher.setAAD(magic);
  cipher.setAuthTag(bytes.subarray(-16));
  try {
    const value = JSON.parse(
      Buffer.concat([cipher.update(bytes.subarray(36, -16)), cipher.final()]).toString("utf8"),
    );
    if (
      value.version === 1 &&
      value.source === "cloud" &&
      Object.keys(columns).every((t) => Array.isArray(value.data[t]))
    )
      return value;
  } catch {}
  throw new CopyIssue(
    "Check the backup passphrase and file. Authentication or format check failed.",
  );
}
async function settings(c) {
  await c.query(
    "SET LOCAL TIME ZONE 'UTC'; SET LOCAL DateStyle='ISO, YMD'; SET LOCAL bytea_output='hex'; SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='45s'",
  );
}
// PostgreSQL generates the JSON, preserving timestamp precision, numeric values and bytea.
async function rows(c, table) {
  const result = await c.query(
    `SELECT row_to_json(t)::text AS doc FROM (SELECT ${columns[table]} FROM ${table}) t`,
  );
  return result.rows.map((r) => r.doc).sort();
}
export async function capture(c, source) {
  check(["cloud", "local"].includes(source), "Choose a Hub source.");
  await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  try {
    await c.query("SET LOCAL search_path TO public");
    await settings(c);
    check(
      (
        await c.query(
          "SELECT 1 FROM members WHERE id=1 AND name='admin' AND active AND role='Admin'",
        )
      ).rowCount,
      "Expected the original active admin (ID 1).",
    );
    if (source === "local") {
      check(
        !(
          await c.query(
            "SELECT 1 FROM facebook_schedules WHERE status IN ('Scheduled','Unconfirmed') UNION ALL SELECT 1 FROM items WHERE facebook_delivery='Unconfirmed' LIMIT 1",
          )
        ).rowCount,
        "Resolve scheduled or unconfirmed deliveries on the laptop first.",
      );
    }
    check(
      Number(
        (
          await c.query(
            "SELECT coalesce(sum(octet_length(image)+octet_length(thumbnail)),0) n FROM media",
          )
        ).rows[0].n,
      ) <
        maxBytes / 2,
      "Media exceeds the pilot limit.",
    );
    const data = {};
    let size = 0;
    for (const t of Object.keys(columns)) {
      data[t] = t === "gemini_daily_usage" && source === "local" ? [] : await rows(c, t);
      size += Buffer.byteLength(JSON.stringify(data[t]));
      check(size < maxBytes - 4096, "Content exceeds the 96 MiB encoded pilot limit.");
    }
    return { version: 1, source, data };
  } finally {
    await c.query("ROLLBACK");
  }
}

export function planId(snapshot, destination) {
  return createHash("sha256")
    .update(JSON.stringify([destination, snapshot]))
    .digest("hex")
    .slice(0, 16);
}

async function insert(c, t, docs, offset) {
  const fields = columns[t];
  const extra = t === "members" ? ",role,active,secret" : "";
  const selected =
    t === "members"
      ? "id,name,'Viewer',false,$2"
      : t === "events"
        ? "id+$2::int,actor,item,action,happened"
        : fields;
  const suffix = t === "members" ? " WHERE id<>1" : "";
  const values = t === "members" ? [await hashPassword(random())] : t === "events" ? [offset] : [];
  for (let start = 0; start < docs.length; start += 100) {
    // Keep referenced parents before their children when a table needs several chunks.
    const part = docs.slice(start, start + 100);
    await c.query(
      `INSERT INTO ${t} (${fields}${extra}) OVERRIDING SYSTEM VALUE
      SELECT ${selected} FROM json_populate_recordset(NULL::${t},$1::json)${suffix}`,
      ["[" + part.join(",") + "]", ...values],
    );
  }
}

async function target(c, write) {
  if (write)
    await c.query(
      `LOCK TABLE ${Object.keys(columns).join(",")},facebook_connection,instagram_connection,x_connection,facebook_schedules,invites IN SHARE ROW EXCLUSIVE MODE`,
    );
  const {
    rows: [r],
  } = await c.query(
    `SELECT
    (SELECT count(*) FROM members)=1 AND EXISTS(SELECT 1 FROM members WHERE id=1 AND name='admin' AND role='Admin' AND active)
    AND NOT EXISTS(SELECT FROM invites WHERE expires>now())
    AND NOT EXISTS(SELECT FROM events WHERE action=$1 OR item IS NOT NULL)
    AND NOT EXISTS(SELECT FROM facebook_schedules)
    AND EXISTS(SELECT FROM facebook_connection WHERE slot=1 AND status='Disconnected')
    AND EXISTS(SELECT FROM instagram_connection WHERE slot=1 AND snapshot IS NULL)
    AND EXISTS(SELECT FROM x_connection WHERE slot=1 AND snapshot IS NULL AND pending IS NULL)
    AND ${Object.keys(columns)
      .filter((k) => !["members", "stations", "events", "gemini_daily_usage"].includes(k))
      .map((t) => "NOT EXISTS(SELECT FROM " + t + ")")
      .join(" AND ")}
    AS ok, (SELECT coalesce(max(id),0) FROM events) AS offset_id`,
    [marker],
  );
  check(
    r.ok,
    "Target already in use. Use an empty initialized Hub with one original admin. No existing work will be replaced.",
  );
  return r.offset_id;
}

async function load(c, snapshot, offset) {
  const { data } = snapshot;
  // Only untouched seed rows may be replaced. The target guard has excluded dependent work.
  await c.query("DELETE FROM stations");
  for (const t of Object.keys(columns)) {
    if (t === "gemini_daily_usage" && snapshot.source === "local") continue;
    const docs = [...data[t]];
    if (t === "items" || t === "media") docs.sort((a, b) => JSON.parse(a).id - JSON.parse(b).id);
    if (docs.length) await insert(c, t, docs, offset);
    const actual =
      t === "events"
        ? (
            await c.query(
              "SELECT row_to_json(t)::text doc FROM (SELECT id-$1::int AS id,actor,item,action,happened FROM events WHERE id>$1) t",
              [offset],
            )
          ).rows
            .map((r) => r.doc)
            .sort()
        : await rows(c, t);
    check(
      actual.length === data[t].length && actual.every((row, i) => row === data[t][i]),
      "Content mismatch in " + t + ".",
    );
  }
  for (const [t, field] of Object.entries(sequences)) {
    const next = Number(
      (await c.query(`SELECT coalesce(max(${field}),0)+1 n FROM ${t}`)).rows[0].n,
    );
    check(Number.isSafeInteger(next) && next > 0, "Unexpected sequence position.");
    // ALTER ... RESTART is transactional, including on a failed restore drill.
    await c.query(`ALTER SEQUENCE ${t}_${field}_seq RESTART WITH ${next}`);
  }
}

// Restore into an isolated local schema, then roll the entire drill back.
export async function rehearse(local, snapshot) {
  const schema = await readFile(new URL("./schema.sql", import.meta.url), "utf8");
  const name = "anrvs_drill_" + randomBytes(10).toString("hex");
  await local.query("BEGIN");
  try {
    await settings(local);
    await local.query(`CREATE SCHEMA ${name}; SET LOCAL search_path TO ${name}`);
    await local.query(schema);
    await local.query(cloudTables);
    await local.query("INSERT INTO members(name,role,secret) VALUES('admin','Admin','disabled')");
    const seeds = await rows(local, "stations");
    await load(local, snapshot, 0);
    return seeds;
  } finally {
    await local.query("ROLLBACK");
  }
}

export async function destination(c, snapshot, seeds, commit = false) {
  await c.query(commit ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  try {
    await settings(c);
    await c.query("SET LOCAL search_path TO public");
    const offset = await target(c, commit);
    check(
      JSON.stringify(await rows(c, "stations")) === JSON.stringify(seeds),
      "Target station directory changed. Choose a fresh initialized Hub.",
    );
    if (snapshot.source === "cloud")
      check(
        !(await c.query("SELECT 1 FROM gemini_daily_usage LIMIT 1")).rowCount,
        "Restore requires a fresh target without Gemini usage.",
      );
    if (commit) {
      await load(c, snapshot, offset);
      await c.query("INSERT INTO events(actor,action) VALUES(1,$1)", [marker]);
      await c.query("COMMIT");
    } else await c.query("ROLLBACK");
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  }
}
