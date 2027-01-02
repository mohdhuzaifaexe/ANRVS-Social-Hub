import { timingSafeEqual } from "node:crypto";
import { allowedRequest, hosted, neonOptions } from "../../../lib/hosting.mjs";
import { tracker, trackerReady, TrackerError } from "../../../lib/tracker";
import { AssistError, assistRequest, config, geminiSetupIssues, reserve, reserveGemini, suggest, type Plan } from "../../../lib/reply-assist";
import { captionRequest, caption } from "../../../lib/reply-assist";
import { cloudCommand, pageSettings, health, usage } from "../../../lib/cloud-social";
import { prepare } from "../../../lib/reply-context";
import { XError, xAccount } from "../../../lib/x-account";
import { instagram } from "../../../lib/instagram-store";
import { canDraftIG, reportFor } from "../../../lib/social-view";
import { InstagramError } from "../../../lib/instagram";
import { sessionOptions } from "../../../lib/session.mjs";
import { retentionPreview } from "../../../lib/retention";
import { NextRequest, NextResponse } from "next/server";
import { bindSource, checkLinkedSource, decideSource, refSchema, SourceError, sourcesReady } from "../../../lib/source-store";
import { mediaPage, mediaSummary } from "../../../lib/media-page";
import { Pool, type PoolClient } from "pg";
import {
  facebookAction,
  manageInbox,
  inboxSnapshot,
  manageSchedule,
  publishFacebookPost,
  sendFacebookReply,
  facebookStatus,
  savedComments,
  checkComment,
  PageError,
} from "../../../lib/facebook";
import {batchEligible, batchLimit, batchBodyLimit, privateReply} from "../../../lib/inbox";
import { isClosed, readyForReview } from "../../../lib/evidence";
import { indiaDay } from "../../../lib/calendar";
import { z } from "zod";
import {
  assetId,
  MediaError,
  readImage,
  upload,
  changeImage,
  setImages, mediaPlan, checkMediaReview,
} from "../../../lib/media-store";
import {
  digest,
  random,
  hashPassword,
  matches,
} from "../../../lib/password.mjs";
import {
  xPostLink,
  canAdapt,
  canReopenPost,
  canReopenFacebookReply,
  categories,
  platforms,
  kinds,
  stages,
  evidenceTypes,
  claimTypes,
  isBuiltInStation,
  stations,
  type Member,
  type CommentThread,
} from "../../../lib/desk";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const cache = globalThis as typeof globalThis & { samiti?: Pool };
const cloud = hosted();
const connection = cloud
  ? neonOptions(process.env.DATABASE_URL, true)
  : { connectionString: process.env.DATABASE_URL };
const pool = (cache.samiti ??= new Pool({
  ...connection,
  max: cloud ? 2 : 6,
  connectionTimeoutMillis: cloud ? 12000 : 4000,
}));
if (!pool.listenerCount("error"))
  pool.on("error", (err: Error & { code?: string }) =>
    console.error("Idle database connection dropped", err.code),
  );
const json = (data: unknown, status = 200) =>
  NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
class Problem extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
const url = z
  .string()
  .trim()
  .max(1200)
  .url()
  .refine(
    (s) =>
      s.startsWith("https://") && !new URL(s).username && !new URL(s).password,
    "Use an HTTPS link without credentials.",
  );
const draft = z.object({
  facebook_comment: z.string().regex(/^\d{1,32}:\d{1,32}(?:_\d{1,32})?:\d{1,32}(?:_\d{1,32})?$/).nullish(),
  sourceRef: refSchema.nullish(),
  images: z.array(assetId).max(4).optional(),
  mediaPlan: mediaPlan.optional(),
  kind: z.enum(["Post", "Reply"]),
  platform: z.enum(platforms),
  station: z.string().min(1).max(80),
  title: z.string().trim().min(1).max(140),
  category: z.enum(categories),
  body: z.string().trim().min(1).max(5000),
  incoming: z.string().trim().max(3000),
  source: z.union([z.literal(""), url]),
});
const integer = z.number().int().positive();
const planDate = z.iso
  .date()
  .refine(
    (d) => d >= "2000-01-01" && d <= "2099-12-31",
    "Choose a date from 2000 to 2099.",
  );
const campaignFields = z.object({
  name: z.string().trim().min(1).max(100),
  goal: z.string().trim().max(500),
  starts: planDate,
  ends: planDate,
});
const planFields = z.object({
  day: planDate,
  time: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/),
  assignee: integer,
  campaign: integer.nullable(),
});
const nameField = z
  .string()
  .trim()
  .max(80)
  .regex(/\p{L}/u, "Enter a station name.")
  .transform((v) => v.normalize().replace(/\s+/g, " "));
const stationFields = z.object({
  name: nameField,
  hindi: nameField,
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(
      /^[A-Z][A-Z0-9]{0,7}$/,
      "Use 1–8 letters or digits, starting with a letter.",
    ),
});
const proofLink = z.string().trim().max(1200).refine((value) => {
  if (!value) return true;
  try {
    const link = new URL(value);
    return value.startsWith("https://") && !link.username && !link.password &&
      !/[\s\\]/u.test(value);
  } catch { return false; }
}, "Use an HTTPS link without credentials.");
const proofFields = z.strictObject({
  issuer: z.string().trim().max(140),
  page_ref: z.string().trim().max(60),
  excerpt: z.string().max(1500),
  claim_type: z.union([z.literal(""), z.enum(claimTypes)]),
  issue_owner: integer.nullable(),
  original_post: proofLink,
  correction_url: proofLink,
  resolution_proof: proofLink,
});
async function editorialReady(c: PoolClient) {
  return Boolean((await c.query(`SELECT to_regclass('reply_templates') IS NOT NULL
    AND to_regclass('campaign_comments') IS NOT NULL AND to_regclass('campaign_topics') IS NOT NULL
    AND to_regclass('campaign_stations') IS NOT NULL AND EXISTS (
      SELECT 1 FROM pg_attribute WHERE attrelid='items'::regclass AND attname='reviewer_id' AND NOT attisdropped
    ) AS ready`)).rows[0].ready);
}
async function requireEditorial(c: PoolClient) {
  if (!await editorialReady(c))
    throw new Problem("Run local database setup for campaign links, reviewers and templates.", 409);
}
// The caller owns the campaign row. Topic identity survives later record revisions.
async function saveCampaignLinks(c: PoolClient, id: number, links: unknown) {
  await requireEditorial(c);
  const list = z.array(z.string().min(1).max(128)).max(500);
  const { stations, topics } = z.object({ stations: list, topics: list }).parse(links);
  const active = await trackerReady(c)
    ? "AND NOT EXISTS (SELECT 1 FROM tracker_links t WHERE t.topic=l.topic AND NOT t.active)" : "";
  const records = (await c.query(`SELECT DISTINCT ON (topic) topic, revision, station FROM station_log l
    WHERE topic=ANY($1::text[]) ${active} ORDER BY topic, revision DESC`, [topics])).rows;
  if (records.length !== topics.length || records.some(r => !stations.includes(r.station)))
    throw new Problem("Choose each current record once and include its station.");
  await c.query("DELETE FROM campaign_stations WHERE campaign=$1", [id]);
  const saved = await c.query(`INSERT INTO campaign_stations(campaign,station)
    SELECT $1,station FROM stations WHERE station=ANY($2::text[])`, [id, stations]);
  if (saved.rowCount !== stations.length) throw new Problem("Choose each existing station only once.");
  await c.query("DELETE FROM campaign_topics WHERE campaign=$1 AND NOT(topic=ANY($2::text[]))", [id, topics]);
  await c.query(`INSERT INTO campaign_topics(campaign,topic,linked_revision)
    SELECT $1,u.topic,u.rev FROM unnest($2::text[],$3::int[]) AS u(topic,rev)
    ON CONFLICT DO NOTHING`, [id, records.map(r => r.topic), records.map(r => r.revision)]);
}
async function proofReady(c: PoolClient) {
  return !!(await c.query("SELECT to_regclass('public.station_proof') AS proof")).rows[0].proof;
}

async function saveProof(
  c: PoolClient, topic: string, revision: number, f: z.infer<typeof logFields>,
) {
  const p = f.proof;
  if (!(await proofReady(c))) {
    if (p && Object.values(p).some(Boolean))
      throw new Problem("Run local database setup before saving evidence details.", 409);
    return;
  }
  if (!p) {
    if (revision > 1 && (await c.query(
      "SELECT 1 FROM station_proof WHERE topic=$1 AND revision=$2", [topic, revision-1],
    )).rowCount) throw new Problem("Refresh to edit the current evidence details.", 409);
    return;
  }
  if (!Object.values(p).some(Boolean)) return;
  if (p.issue_owner !== null) {
    if (f.kind !== "Issue" || !(await c.query(
      "SELECT 1 FROM members WHERE id=$1 AND active AND role <> 'Viewer' FOR SHARE",
      [p.issue_owner],
    )).rowCount) throw new Problem("Choose an active team writer for an issue.");
  }
  if (p.resolution_proof && (f.kind !== "Issue" || f.status !== "Resolved"))
    throw new Problem("Resolution proof belongs to a resolved issue.");
  if (!!p.original_post !== !!p.correction_url ||
      (p.original_post && new URL(p.original_post).href === new URL(p.correction_url).href))
    throw new Problem("Add separate links for the original post and its correction.");
  if (f.evidence === "None" && (p.issuer || p.page_ref || p.excerpt))
    throw new Problem("Select a source type before entering document details.");
  if (p.excerpt && !p.excerpt.trim()) throw new Problem("Enter a document excerpt or leave it empty.");
  if (f.kind === "Project" && f.status !== "Proposed" &&
      ["Petition","Field report","Survey"].includes(p.claim_type))
    throw new Problem("A petition, field report or survey cannot establish project approval.");
  await c.query(
    `INSERT INTO station_proof(topic,revision,issuer,page_ref,excerpt,claim_type,issue_owner,
      original_post,correction_url,resolution_proof) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [topic,revision,p.issuer,p.page_ref,p.excerpt,p.claim_type,p.issue_owner,
      p.original_post,p.correction_url,p.resolution_proof],
  );
}

const logFields = z.object({
  proof: proofFields.optional(),
  follow_up: planDate.nullable().optional(),
  source_checked: z.boolean().default(false),
  title: z.string().trim().min(1).max(140),
  notes: z.string().trim().max(3000),
  kind: z.enum(kinds),
  status: z.string(),
  evidence: z.enum(evidenceTypes),
  reference: z.string().trim().max(180),
  source: z.union([z.literal(""), url]),
  document_date: z.iso
    .date()
    .refine((d) => d >= "0001-01-01")
    .nullable(),
});
async function stationName(c: PoolClient, key: string) {
  const row = (
    await c.query("SELECT name FROM stations WHERE station=$1 FOR KEY SHARE", [
      key,
    ])
  ).rows[0];
  if (!row) throw new Problem("Unknown station. Refresh and try again.");
  return row.name as string;
}
const assignable = z.enum(["Reviewer", "Creator", "Viewer"]);
const account = z.object({
  name: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_-]{3,36}$/),
  password: z.string().min(12).max(128),
});
async function current(req: NextRequest, c: PoolClient): Promise<Member> {
  const token = digest(req.cookies.get("hub_session")?.value || "");
  // Serialize writes for the same account, including suspension and password changes.
  // Allow FK checks on the author while another editor inserts a log revision.
  const lock = req.method === "POST" ? " FOR NO KEY UPDATE OF m" : "";
  const me = (
    await c.query(
      "SELECT m.id,m.name,m.role FROM members m JOIN sessions s ON m.id=s.member WHERE m.active AND s.token=$1 AND s.expires>now()" +
        lock,
      [token],
    )
  ).rows[0];
  // The session may have been revoked while acquiring the member lock.
  if (
    !me ||
    (lock &&
      !(
        await c.query(
          "SELECT 1 FROM sessions WHERE token=$1 AND member=$2 AND expires>now()",
          [token, me.id],
        )
      ).rowCount)
  )
    throw new Problem("Please sign in again.", 401);
  return me;
}
async function db(fn: (c: PoolClient) => Promise<NextResponse>) {
  let c: PoolClient | undefined;
  try {
    if (!connection) throw new Problem("Check the Production database settings.", 503);
    if (!process.env.DATABASE_URL)
      throw new Problem(
        "Add DATABASE_URL to .env.local and run npm run setup.",
        503,
      );
    c = await pool.connect();
    await c.query("BEGIN");
    const response = await fn(c);
    await c.query("COMMIT");
    return response;
  } catch (e) {
    await c?.query("ROLLBACK").catch(() => {});
    if (
      e instanceof Problem ||
      e instanceof SourceError ||
      e instanceof AssistError ||
      e instanceof TrackerError ||
      e instanceof XError ||
      e instanceof InstagramError ||
      e instanceof MediaError ||
      e instanceof PageError
    )
      return json({ error: e.message }, e.status);
    if (e instanceof z.ZodError)
      return json(
        {
          error:
            "Check " + e.issues[0].path.join(".") + " — " + e.issues[0].message,
        },
        400,
      );
    if ((e as { code?: string }).code === "55P03")
      return json({ error: "A member is being updated. Refresh the workspace." }, 409);
    if ((e as { code?: string }).code === "23505") {
      const field = (e as { constraint?: string }).constraint;
      if (field === "items_facebook_comment")
        return json({ error: "A teammate already drafted a reply. Refresh to open it." }, 409);
      if (field === "items_group_platform")
        return json(
          { error: "That platform already has a version. Refresh to open it." },
          409,
        );
      if (field === "campaigns_name_unique")
        return json({ error: "A campaign already uses this name." }, 409);
      if (field === "station_name_unique" || field === "stations_code_key")
        return json(
          { error: "A station already uses that name or code." },
          409,
        );
      if (field === "station_log_pkey")
        return json(
          { error: "Another update was saved. Refresh before editing again." },
          409,
        );
      return json({ error: "That username is taken." }, 409);
    }
    console.error("Hub request failed", (e as { code?: string }).code);
    return json(
      {
        error: cloud ? "Cloud workspace unavailable. Check the database and schema." : "Database unavailable. Check PostgreSQL and run npm run setup.",
      },
      503,
    );
  } finally {
    c?.release();
  }
}
// All callers lock the member before touching these counters. A failed
// authentication returns JSON so db() commits its counter instead of rolling back.
async function checkLimit(c: PoolClient, bucket: string) {
  await c.query("DELETE FROM auth_limits WHERE until_time<=now()");
  const row = (
    await c.query(
      `INSERT INTO auth_limits(bucket,until_time) VALUES ($1,now()+interval '5 minutes')
     ON CONFLICT(bucket) DO UPDATE SET bucket=excluded.bucket
     RETURNING failures,ceil(extract(epoch FROM until_time-now()))::int AS seconds`,
      [bucket],
    )
  ).rows[0];
  if (row.failures < 5) return null;
  const seconds = Math.max(1, row.seconds);
  const res = json(
    {
      error: "Too many failed attempts. Try again in " + seconds + " seconds.",
    },
    429,
  );
  res.headers.set("Retry-After", String(seconds));
  return res;
}
async function failure(
  c: PoolClient,
  bucket: string,
  message: string,
  status: number,
) {
  await c.query("UPDATE auth_limits SET failures=failures+1 WHERE bucket=$1", [
    bucket,
  ]);
  return json({ error: message }, status);
}
const dummySecret = random() + "." + "0".repeat(128);
const clearLimit = (c: PoolClient, bucket: string) =>
  c.query("DELETE FROM auth_limits WHERE bucket=$1", [bucket]);

function xRequest(req: NextRequest, c: PoolClient, me: Member, input?: Record<string, unknown>) {
  if (!cloud && (!/^127\.0\.0\.1(?::[0-9]+)?$/.test(req.headers.get("host") ?? "") || req.nextUrl.protocol !== "http:"))
    throw new Problem("Use the local 127.0.0.1 workspace for X.", 403);
  return xAccount(c, me, digest(req.cookies.get("hub_session")?.value || ""), () => current(req,c), input);
}

function instagramRequest(req: NextRequest, c: PoolClient, me: Member, input?: Record<string, unknown>) {
  if (!cloud && (!/^127\.0\.0\.1(?::[0-9]+)?$/.test(req.headers.get("host") ?? "") || req.nextUrl.protocol !== "http:"))
    throw new Problem("Use the local 127.0.0.1 workspace for Instagram.", 403);
  return instagram(c, me, digest(req.cookies.get("hub_session")?.value || ""), () => current(req,c), input);
}

// Optional external monitoring. This endpoint never claims a job or dispatches a post.
function scheduleReport(req: NextRequest) {
  const secret = process.env.CRON_SECRET || "";
  const auth = Buffer.from(req.headers.get("authorization") || "");
  const expected = Buffer.from("Bearer " + secret);
  if (!cloud || secret.length < 32 || auth.length !== expected.length || !timingSafeEqual(auth, expected))
    return json({ error: "Schedule check unavailable." }, 403);
  return db(async (c) => {
    await c.query("SET TRANSACTION READ ONLY");
    const counts = await c.query(
      "SELECT count(*) FILTER (WHERE status='Scheduled' AND due<=now())::int AS due, " +
      "count(*) FILTER (WHERE status='Unconfirmed')::int AS unconfirmed FROM facebook_schedules",
    );
    return json({ ...counts.rows[0], publishing: false });
  });
}

export async function GET(req: NextRequest) {
  if (!allowedRequest(req.headers, req.nextUrl.protocol, false))
    return json({ error: "Use the production workspace address or the local launcher." }, 403);
  if (req.nextUrl.searchParams.has("scheduledCheck")) return scheduleReport(req);
  return db(async (c) => {
    await c.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
    const me = await current(req, c);
    if (req.nextUrl.searchParams.has("cloudStatus")) {
      if (!cloud || me.role === "Viewer") throw new Problem("Unavailable.",403);
      const settings=config();
      return json({
        usage: settings?.mode==="gemini" ? await usage(c,indiaDay(Date.now()),settings.limit) : null,
        accounts: me.role==="Admin" ? await health(c,Date.now()) : undefined,
      });
    }
    if (req.nextUrl.searchParams.has("xAccount")) return json(await xRequest(req,c,me));
    if (req.nextUrl.searchParams.has("instagram")) {
      const view = await instagramRequest(req,c,me);
      const section = req.nextUrl.searchParams.get("instagram");
      if (section === "revision")
        return json({revision: view.revision, account: view.snapshot?.allowed && view.snapshot.expires > Date.now()
          ? view.snapshot.account.id : undefined, mode: view.mode});
      if (section === "report") {
        const feed = await c.query("SELECT jsonb_array_length(feed) AS posts FROM facebook_connection WHERE slot=1 AND page_id IS NOT NULL AND revision::text=$1", [req.nextUrl.searchParams.get("revision")]);
        return json({
          ig: reportFor(view),
          posts: feed.rows[0]?.posts ?? null,
          accounts: cloud ? await health(c, Date.now()) : [],
        });
      }
      if (section === "inbox" && view.snapshot)
        return json({ ...view, snapshot: { ...view.snapshot,
          media: view.snapshot.media.map(m => ({ ...m, thumb: null })) } });
      return json(view);
    }
    const days = req.nextUrl.searchParams.getAll("retentionDays");
    if (days.length) {
      if (me.role !== "Admin") throw new Problem("Admin access required.", 403);
      if (days.length !== 1 || !/^[1-9][0-9]{0,4}$/.test(days[0]) || Number(days[0]) > 36500)
        throw new Problem("Enter a whole number of days from 1 to 36500.");
      return json(await retentionPreview(c, Number(days[0]), await proofReady(c)));
    }
    const inbox = req.nextUrl.searchParams.get("facebookInbox");
    if (inbox !== null) {
      const data = await inboxSnapshot(c, me, inbox);
      if (!await editorialReady(c)) return json(data);
      const campaignLinks: Record<string, number[]> = {};
      const links = await c.query(`SELECT l.* FROM campaign_comments l JOIN facebook_connection f
        ON f.page_id=l.page_id WHERE f.slot=1 AND f.revision::text=$1`, [inbox]);
      for (const l of links.rows) {
        const thread: CommentThread | undefined = data.threads[l.post_id];
        if (thread?.comments.some(e => e.id === l.comment_id && !e.own && e.moderation?.action !== "Ignore")) {
          const key = [l.page_id,l.post_id,l.comment_id].join(":");
          (campaignLinks[key] ??= []).push(l.campaign);
        }
      }
      return json({ ...data, campaignLinks });
    }
    const post = req.nextUrl.searchParams.get("facebookThread");
    if (post !== null)
      return json(await savedComments(c, post, req.nextUrl.searchParams.get("revision")));
    if (req.nextUrl.searchParams.has("facebookAnalytics")) {
      const { rows } = await c.query(
        "SELECT analytics FROM facebook_connection WHERE slot=1 AND page_id IS NOT NULL AND revision::text=$1",
        [req.nextUrl.searchParams.get("facebookAnalytics")],
      );
      if (!rows.length)
        throw new Problem("Connection changed. Refresh the workspace.", 409);
      return json({ report: rows[0].analytics });
    }
    if (req.nextUrl.searchParams.has("facebookFeed")) {
      const { rows } = await c.query(
        "SELECT feed FROM facebook_connection WHERE slot=1 AND page_id IS NOT NULL AND revision::text=$1",
        [req.nextUrl.searchParams.get("facebookFeed")],
      );
      if (!rows.length)
        throw new Problem("Connection changed. Refresh the workspace.", 409);
      return json({ posts: rows[0].feed });
    }
    if (req.nextUrl.searchParams.has("image"))
      return readImage(c, req.nextUrl.searchParams);
    if (req.nextUrl.searchParams.has("mediaPage"))
      return json(await mediaPage(c, req.nextUrl.searchParams));
    const { media, mediaStats } = await mediaSummary(c, req.nextUrl.searchParams);
    const members = (
      await c.query(
        `SELECT id,name,role,active,access_version,
          CASE WHEN $1 OR id=$2 THEN last_login END AS last_login,
          CASE WHEN $1 OR id=$2 THEN (SELECT count(*)::int FROM sessions s
            WHERE s.member=m.id AND s.expires>now()) END AS session_count
          FROM members m ORDER BY active DESC, id`,
        [me.role === "Admin", me.id],
      )
    ).rows;
    const sourceReady = await sourcesReady(c);
    const sourceField = sourceReady
      ? `(SELECT jsonb_build_object('topic',s.topic,'revision',s.revision) FROM item_sources s WHERE s.item=i.id)`
      : "NULL::jsonb";
    const items = (
      await c.query(
        `SELECT i.*,m.name AS writer,p.assignee,p.campaign,${sourceField} AS "sourceRef",
          job.status AS schedule_status,job.note AS schedule_note,
          to_char(job.due AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD"T"HH24:MI') AS schedule_at,
          job.updated AS schedule_updated,job.page_id AS schedule_page,
          owner.name AS schedule_admin,
          COALESCE((SELECT jsonb_object_agg(a.media_id, jsonb_build_object(
            'alt', COALESCE(a.version_alt,photo.alt), 'rights',a.rights,
            'credit',a.credit, 'revision',photo.revision))
            FROM item_media a JOIN media photo ON photo.id=a.media_id WHERE a.item=i.id),
            '{}'::jsonb) AS "mediaPlan",
          ARRAY(SELECT media_id FROM item_media WHERE item=i.id ORDER BY position) AS images,
          to_char(p.due AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD"T"HH24:MI') AS due
          FROM items i JOIN members m ON m.id=i.author
          LEFT JOIN post_plans p ON p.item=i.id
          LEFT JOIN LATERAL (SELECT * FROM facebook_schedules WHERE item=i.id ORDER BY id DESC LIMIT 1) job ON true
          LEFT JOIN members owner ON owner.id=job.actor ORDER BY i.updated DESC,i.id DESC`,
      )
    ).rows;
    const events = (
      await c.query(
        "SELECT e.id,e.action,e.happened,m.name,i.title FROM events e JOIN members m ON e.actor=m.id LEFT JOIN items i ON e.item=i.id ORDER BY e.id DESC LIMIT 50",
      )
    ).rows;
    const invites =
      me.role === "Admin"
        ? (
            await c.query(
              "SELECT invite_id,role,expires FROM invites WHERE expires>now() ORDER BY invite_id DESC",
            )
          ).rows
        : [];
    const hasRecovery = (
      await c.query(
        "SELECT recovery_hash IS NOT NULL AS ready FROM members WHERE id=$1",
        [me.id],
      )
    ).rows[0].ready;
    const directory = (
      await c.query(
        "SELECT station,name,hindi,code,revision FROM stations ORDER BY position",
      )
    ).rows;
    const activeTopics = await trackerReady(c)
      ? "WHERE NOT EXISTS (SELECT 1 FROM tracker_links t WHERE t.topic=l.topic AND NOT t.active)"
      : "";
    const hasProof = await proofReady(c);
    const proofSelect = hasProof ? "to_jsonb(p) - 'topic' - 'revision'" : "NULL::jsonb";
    const proofJoin = hasProof ? "LEFT JOIN station_proof p ON p.topic=l.topic AND p.revision=l.revision" : "";
    const log = (
      await c.query(`SELECT l.*, ${proofSelect} AS proof, to_char(l.document_date,'YYYY-MM-DD') AS document_date,
      to_char(l.follow_up,'YYYY-MM-DD') AS follow_up, m.name AS editor
      FROM station_log l JOIN members m ON m.id=l.actor ${proofJoin} ${activeTopics} ORDER BY l.updated DESC, l.revision DESC, l.topic`)
    ).rows;
    const ready = await editorialReady(c);
    const extra = ready ? `
      ARRAY(SELECT station FROM campaign_stations WHERE campaign=c.id ORDER BY station) AS stations,
      ARRAY(SELECT topic FROM campaign_topics WHERE campaign=c.id ORDER BY topic) AS topics,` : "";
    const campaigns = (
      await c.query(`SELECT id,name,goal,revision,${extra}
        to_char(starts,'YYYY-MM-DD') AS starts,to_char(ends,'YYYY-MM-DD') AS ends
        FROM campaigns c ORDER BY starts DESC,id DESC`)
    ).rows;
    return json({
      unreadComments: (await c.query(
        `SELECT count(*)::int AS total FROM facebook_connection f
         CROSS JOIN members m CROSS JOIN LATERAL jsonb_each(f.comment_threads) t
         CROSS JOIN LATERAL jsonb_array_elements(t.value->'comments') e
         WHERE f.slot=1 AND f.page_id IS NOT NULL AND m.id=$1
         AND NOT (e.value ? 'own')
         AND (e.value #>> '{moderation,action}') IS DISTINCT FROM 'Ignore'
         AND (e.value->>'arrival')::int > m.facebook_seen`, [me.id]
      )).rows[0].total,
      schedules: (await c.query(`SELECT s.id,s.item,s.status,s.note,m.name AS actor,
        to_char(s.due AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI') AS due
        FROM facebook_schedules s JOIN members m ON m.id=s.actor
        WHERE s.status<>'Scheduled' ORDER BY s.updated DESC,s.id DESC LIMIT 50`)).rows,
      sourceReady,
      sourceDecisions: sourceReady ? (await c.query(
        "SELECT item,topic,revision,actor,correction FROM source_decisions ORDER BY checked_at DESC,item DESC"
      )).rows : [],
      proofReady: hasProof,
      editorialReady: ready,
      templates: ready && me.role !== "Viewer"
        ? (await c.query("SELECT id,topic,body,revision FROM reply_templates ORDER BY topic,id")).rows : [],
      replyAssistance: me.role !== "Viewer" ? config()?.mode ?? "off" : "off",
      replySetupIssues: cloud && me.role === "Admin" ? geminiSetupIssues() : undefined,
      hosted: cloud,
      preview: process.env.ANRVS_PREVIEW === "1",
      facebook: cloud ? { ...await facebookStatus(c), ready: pageSettings().ready, setupPage: me.role==="Admin" ? pageSettings().setupPage : undefined, scheduler: false } : await facebookStatus(c),
      campaigns,
      mediaStats,
      media,
      me,
      members,
      items,
      events,
      invites,
      hasRecovery,
      directory,
      log,
    });
  });
}
// Runs inside db()'s transaction. Keep the same snapshot while validating and
// saving every row. A concurrent single draft is caught by the unique index.
const batchInput = z
  .object({
    action: z.literal("facebookDraftBatch"),
    pageId: z.string().regex(/^\d{1,32}$/),
    revision: integer,
    target: z.enum(["Draft", "In review"]),
    entries: z
      .array(
        z
          .object({
            key: draft.shape.facebook_comment.unwrap().unwrap(),
            station: draft.shape.station,
            synced: z.iso.datetime(),
            checked: z.iso.datetime(),
            authorReview: z.object({
              version: z.number().int().positive(),
              profile: z.number().int().nonnegative(),
            }).strict().optional(),
            assignmentVersion: z.number().int().nonnegative(),
            body: z.string().trim().min(1).max(batchBodyLimit),
            reviewed: z.boolean(),
          })
          .strict(),
      )
      .min(1)
      .max(batchLimit),
  })
  .strict();

async function draftBatch(c: PoolClient, me: Member, input: unknown) {
  if (me.role === "Viewer") throw new Problem("Read-only access.", 403);
  const { pageId, revision, target, entries } = batchInput.parse(input);
  const keys = entries.map((e) => e.key);
  if (new Set(keys).size !== keys.length)
    throw new Problem("Select each comment once.");
  if (target === "In review" && entries.some((e) => !e.reviewed))
    throw new Problem(
      "Check the wording and station of each reply before review.",
    );
  const connection = await c.query(
    "SELECT feed,comment_threads,profile_version FROM facebook_connection WHERE slot=1 AND page_id=$1 AND revision=$2 FOR SHARE",
    [pageId, revision],
  );
  if (!connection.rowCount)
    throw new Problem("Page or feed changed. Refresh the inbox.", 409);
  const { feed, comment_threads } = connection.rows[0] as {
    feed: { id: string }[];
    comment_threads: Record<string, CommentThread>;
  };
  const linked = await c.query(
    "SELECT facebook_comment FROM items WHERE facebook_comment=ANY($1::text[])",
    [keys],
  );
  if (linked.rowCount)
    throw new Problem(
      "A reply already exists. Refresh the inbox and open the saved reply.",
      409,
    );
  // A check can be undone in another tab while the preview is open.
  // The connection lock keeps these private versions stable until commit.
  if (entries.some((entry) => entry.authorReview !== undefined)) {
    const reviews = await c.query(
      `SELECT page_id || ':' || post_id || ':' || comment_id AS key, version
       FROM facebook_author_reviews WHERE member=$1 AND page_id=$2 AND checked`,
      [me.id, pageId],
    );
    const active = new Map(reviews.rows.map((r) => [r.key, r.version]));
    if (entries.some((e) => e.authorReview !== undefined &&
        (active.get(e.key) !== e.authorReview.version ||
         connection.rows[0].profile_version !== e.authorReview.profile)))
      throw new Problem("Author check changed. Refresh the inbox. No drafts saved.", 409);
  }
  const now = Date.now();
  const titles = new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  });
  const ids: number[] = [];
  for (const [index, e] of entries.entries()) {
    const [page, post, id] = e.key.split(":");
    const thread = comment_threads[post];
    const comment = thread?.comments.find((row) => row.id === id);
    if (
      page !== pageId ||
      !feed.some((p) => p.id === post) ||
      !comment ||
      thread.synced !== e.synced ||
      comment.replyCheck?.checked !== e.checked ||
      (comment.assignmentVersion ?? 0) !== e.assignmentVersion ||
      !batchEligible(comment, now) ||
      privateReply(comment.text)
    )
      throw new Problem(
        "Comment " +
          (index + 1) +
          " changed or needs a fresh Page reply check. No drafts saved.",
        409,
      );
    if (privateReply(e.body) || e.body.includes("\0"))
      throw new Problem(
        "Remove private details or invalid characters from reply " +
          (index + 1) +
          ".",
      );
    await stationName(c, e.station);
    const title =
      "Facebook reply · " + titles.format(new Date(comment.created)) + " IST";
    const row = await c.query(
      `INSERT INTO items(kind,platform,station,title,category,body,incoming,author,facebook_comment,state)
     VALUES('Reply','Facebook',$1,$2,'Feedback',$3,$4,$5,$6,$7) RETURNING id`,
      [e.station, title, e.body, comment.text, me.id, e.key, target],
    );
    const item = row.rows[0].id;
    ids.push(item);
    await c.query("INSERT INTO events(actor,item,action) VALUES($1,$2,$3)", [
      me.id,
      item,
      target === "Draft"
        ? "drafted a Facebook reply"
        : "drafted a Facebook reply and submitted it for review",
    ]);
  }
  return json({ ids, state: target });
}

// Reserve before inference. A timeout or client disconnect must not refund a request.
async function assist(req: NextRequest, raw: unknown) {
  if (!cloud && (
    !/^127\.0\.0\.1(?::[0-9]+)?$/.test(req.headers.get("host") ?? "") ||
    req.nextUrl.protocol !== "http:"
  ))
    return json({ error: "Use the local 127.0.0.1 workspace for reply assistance." }, 403);
  const settings = config();
  const input = assistRequest.safeParse(raw);
  // Recheck a saved Instagram source before reserving quota and again after inference.
  async function verifyIG(c: PoolClient, me: Member) {
    if (!input.success || !input.data.instagram) return;
    const {instagram: ref, incoming, platform, linked} = input.data;
    if (!cloud || me.role !== "Admin" || platform !== "Instagram" || linked)
      throw new Problem("Instagram assistance unavailable.", 403);
    const view = await instagramRequest(req, c, me);
    const [, account, post, id] = ref.key.split(":");
    const saved = view.snapshot;
    const comment = saved?.media.find(m => m.id === post)?.comments?.find(x => x.id === id);
    if (view.mode !== "live" || view.revision !== ref.revision || !saved?.allowed ||
        saved.account.id !== account || saved.expires <= Date.now() ||
        !comment || comment.text !== incoming || !canDraftIG(incoming))
      throw new Problem("Instagram changed. Refresh and check the original comment.", 409);
  }
  const state: { plan?: Plan; actor?: number; remaining?: number } = {};
  const first = await db(async (c) => {
    const me = await current(req, c);
    if (me.role === "Viewer") throw new Problem("Read-only access.", 403);
    if (!settings) throw new Problem("Reply assistance is off. Use the Hindi templates.", 403);
    if (!input.success || input.data.mode !== settings.mode)
      throw new Problem("Check the station, comment and assistance mode. Limit 1,200 characters.");
    const today = indiaDay(Date.now());
    state.actor = me.id;
    await verifyIG(c, me);
    state.plan = await prepare(c, input.data, today);
    if (settings.mode === "gemini")
      state.remaining = await reserveGemini(c, settings.limit, today);
    if (settings.mode === "ollama") {
      if (!(await c.query("SELECT to_regclass('public.reply_assist_usage') AS name")).rows[0]?.name)
        throw new Problem(
          "Set up the monthly allowance table first. Hindi templates remain available.",
          503,
        );
      state.remaining = (await reserve(c, settings, today.slice(0, 7))).remaining;
    }
    return json({ ok: true });
  });
  if (!first.ok || !settings || !state.plan || !input.success) return first;
  let result;
  try {
    result = await suggest(state.plan, settings);
  } catch (err) {
    return err instanceof AssistError
      ? json({ error: err.message }, err.status)
      : json({ error: "Use a Hindi template. No verified suggestion is available." }, 502);
  }
  // No transaction or account lock is held open while the model runs.
  return db(async (c) => {
    const me = await current(req, c);
    if (me.id !== state.actor || me.role === "Viewer") throw new Problem("Access changed.", 403);
    await verifyIG(c, me);
    const fresh = await prepare(c, input.data, indiaDay(Date.now()));
    if (JSON.stringify(fresh) !== JSON.stringify(state.plan))
      throw new Problem("Station evidence changed. Check it before asking again.", 409);
    return json({ result, mode: settings.mode, remaining: state.remaining });
  });
}

async function postCaption(req:NextRequest,raw:unknown) {
  const settings=config(), parsed=captionRequest.safeParse(raw);
  if (!cloud || settings?.mode!=="gemini") return json({error:"Gemini is off."},403);
  if (!parsed.success) return json({error:"Check the caption options."},400);
  const input=parsed.data;
  const station=async (c:PoolClient)=>{
    const row=(await c.query("SELECT hindi,revision FROM stations WHERE station=$1",[input.station])).rows[0];
    if (!row || !/^[\p{L}\p{M} .()-]{1,80}$/u.test(row.hindi))
      throw new Problem("Check the station name.",409);
    return row;
  };
  let actor:number|undefined, label="", revision=0, remaining=0;
  const first=await db(async c=>{
    const me=await current(req,c);
    if(me.role==="Viewer") throw new Problem("Read-only access.",403);
    actor=me.id;
    const row=await station(c);
    label=row.hindi;
    revision=row.revision;
    remaining=await reserveGemini(c,settings.limit,indiaDay(Date.now()));
    return json({ok:true});
  });
  if (!first.ok) return first;
  let text:string;
  try { text=await caption(input,settings); }
  catch(e) {return e instanceof AssistError?json({error:e.message},e.status):json({error:"Caption unavailable."},502);}
  return db(async c=>{
    const me=await current(req,c);
    if(me.id!==actor || me.role==="Viewer") throw new Problem("Access changed.",403);
    const row=await station(c);
    if(row.revision!==revision || row.hindi!==label) throw new Problem("Station changed. Try again.",409);
    return json({body:label+" · "+text,remaining});
  });
}

export async function POST(req: NextRequest) {
  if (!allowedRequest(req.headers, req.nextUrl.protocol, true))
    return json({ error: "Use this workspace from its own address." }, 403);
  const format = req.headers.get("content-type")?.split(";")[0];
  if (format === "multipart/form-data")
    return db(async (c) => upload(c, req, await current(req, c)));
  if (format !== "application/json")
    return json({ error: "Use this workspace from its own address." }, 403);
  if (Number(req.headers.get("content-length")) > 65536)
    return json({ error: "Request too large." }, 413);
  const input = await req.json().catch(() => null);
  if (!input || typeof input.action !== "string")
    return json({ error: "Invalid request." }, 400);
  if (input.action === "captionAssist") return postCaption(req,input);
  if (input.action === "replyAssist") return assist(req, input);
  return db(async (c) => {
    const { action } = input;
    if (action === "recover") {
      const { name, password } = account.parse(input);
      const recovery = z.string().trim().min(1).max(128).parse(input.recovery);
      const member = (
        await c.query(
          "SELECT id,secret,recovery_hash FROM members WHERE name=$1 AND active FOR UPDATE",
          [name],
        )
      ).rows[0];
      const bucket = "recover:" + digest(name);
      const wait = await checkLimit(c, bucket);
      if (wait) return wait;
      if (!member?.recovery_hash || member.recovery_hash !== digest(recovery))
        return failure(c, bucket, "Check the username and recovery code.", 400);
      if (await matches(password, member.secret))
        throw new Problem("Choose a different password.");
      const replacement = random();
      await c.query(
        "UPDATE members SET secret=$1,recovery_hash=$2 WHERE id=$3",
        [await hashPassword(password), digest(replacement), member.id],
      );
      await c.query("DELETE FROM sessions WHERE member=$1", [member.id]);
      await clearLimit(c, bucket);
      await clearLimit(c, "login:" + digest(name));
      await c.query(
        "INSERT INTO events(actor,action) VALUES($1,'recovered their account and signed out everywhere')",
        [member.id],
      );
      const res = json({ recovered: true, recoveryCode: replacement });
      res.cookies.delete("hub_session");
      return res;
    }
    if (action === "login" || action === "join") {
      const { name, password } = account.parse(input);
      let id: number;
      if (action === "join") {
        const invite = (
          await c.query(
            "DELETE FROM invites WHERE token=$1 AND expires>now() RETURNING role",
            [digest(z.string().parse(input.code).trim())],
          )
        ).rows[0];
        if (!invite)
          throw new Problem("Invalid, expired or already used invite.");
        id = (
          await c.query(
            "INSERT INTO members(name,secret,role) VALUES ($1,$2,$3) RETURNING id",
            [name, await hashPassword(password), invite.role],
          )
        ).rows[0].id;
        await c.query(
          "INSERT INTO events(actor,action) VALUES ($1,'joined the team')",
          [id],
        );
      } else {
        const member = (
          await c.query(
            "SELECT id,secret FROM members WHERE name=$1 AND active FOR UPDATE",
            [name],
          )
        ).rows[0];
        const bucket = "login:" + digest(name);
        const wait = await checkLimit(c, bucket);
        if (wait) return wait;
        const correct = await matches(password, member?.secret ?? dummySecret);
        if (!member || !correct)
          return failure(c, bucket, "Check your username and password.", 401);
        await clearLimit(c, bucket);
        id = member.id;
      }
      await c.query("UPDATE members SET last_login=now() WHERE id=$1", [id]);
      const token = random();
      await c.query("DELETE FROM sessions WHERE expires<=now()");
      await c.query("INSERT INTO sessions(token,member) VALUES ($1,$2)", [
        digest(token),
        id,
      ]);
      const res = json({ ok: true });
      res.cookies.set("hub_session", token, sessionOptions(req.nextUrl.protocol));
      return res;
    }
    const me = await current(req, c);
    if (action.startsWith("tracker"))
      return json(await tracker(c, me, input, indiaDay(Date.now())));
    if (action.startsWith("x")) return json(await xRequest(req,c,me,input));
    if (action.startsWith("instagram"))
      return json(await instagramRequest(req,c,me,input));
    if (action.startsWith("facebook")) {
      const command = cloud ? cloudCommand(input,me.role) : input;
      if (!command) throw new Problem("This Facebook action is disabled in the hosted workspace.",403);
      if (!cloud && (
        !/^127\.0\.0\.1(?::[0-9]+)?$/.test(req.headers.get("host") ?? "") ||
        req.headers.get("origin") !== "http://" + req.headers.get("host")
      ))
        throw new Problem(
          "Use the local 127.0.0.1 workspace for Facebook setup.",
          403,
        );
      if (action === "facebookCampaignLink") {
        await requireEditorial(c);
        return json(await manageInbox(c, me, input));
      }
      if (action === "facebookDraftBatch") return draftBatch(c, me, input);
      if (action === "facebookModerate" || action === "facebookAuthorReview" || action === "facebookInboxSeen" || action === "facebookAssignComment" || action === "facebookOwnComment")
        return json(await manageInbox(c, me, input));
      if (process.env.ANRVS_PREVIEW === "1")
        throw new Problem("Facebook and scheduling are disabled in local preview.", 403);
      if (cloud && ["facebookSchedulePost","facebookCancelSchedule","facebookPublishPost","facebookSendReply"].includes(action))
        throw new Problem("Manual sharing only.",403);
      if (
        action === "facebookSchedulePost" ||
        action === "facebookCancelSchedule"
      )
        return json(await manageSchedule(c, me, input));
      if (action === "facebookPublishPost")
        return json(
          await publishFacebookPost(c, me, input, () => current(req, c)),
        );
      if (action === "facebookSendReply")
        return json(
          await sendFacebookReply(c, me, input, () => current(req, c)),
        );
      const result = await facebookAction(c, me, command);
      if (cloud) {
        const fresh=await current(req,c);
        if (fresh.id!==me.id || fresh.role!=="Admin") throw new Problem("Access changed.",403);
        return json(result);
      }
      if (
        [
          "facebookConnect",
          "facebookConnectById",
          "facebookDisconnect",
        ].includes(action)
      ) {
        await c.query(
          `WITH stopped AS (
          UPDATE facebook_schedules SET status='Cancelled',updated=clock_timestamp(),note='Page connection changed'
          WHERE status='Scheduled' RETURNING item)
          INSERT INTO events(actor,item,action) SELECT $1,item,'cancelled schedule after Page connection changed' FROM stopped`,
          [me.id],
        );
      }
      return json(result);
    }
    if (action === "logout") {
      await c.query("DELETE FROM sessions WHERE token=$1", [
        digest(req.cookies.get("hub_session")!.value),
      ]);
      const res = json({ ok: true });
      res.cookies.delete("hub_session");
      return res;
    }
    if (action === "revokeInvite") {
      if (me.role !== "Admin")
        throw new Problem("Only admins can revoke invitations.", 403);
      const id = integer.parse(input.inviteId);
      const revoked = await c.query(
        "DELETE FROM invites WHERE invite_id=$1 AND expires>now() RETURNING role",
        [id],
      );
      if (!revoked.rowCount)
        throw new Problem("Invitation is no longer active. Refresh Team.", 409);
      await c.query("INSERT INTO events(actor,action) VALUES ($1,$2)", [
        me.id,
        "revoked " + revoked.rows[0].role + " invitation #" + id,
      ]);
      return json({ message: "Invitation revoked." });
    }
    if (action === "invite") {
      if (me.role !== "Admin")
        throw new Problem("Only admins can invite members.", 403);
      const role = assignable.parse(input.role);
      const code = random();
      const issued = await c.query(
        "INSERT INTO invites(token,role,issuer) VALUES ($1,$2,$3) RETURNING invite_id",
        [digest(code), role, me.id],
      );
      await c.query("INSERT INTO events(actor,action) VALUES ($1,$2)", [
        me.id,
        "created an invitation for a " + role,
      ]);
      return json({ code, inviteId: issued.rows[0].invite_id });
    }
    if (action === "password" || action === "newRecovery") {
      const oldPassword = z
        .string()
        .min(1)
        .max(128)
        .parse(input.currentPassword);
      const bucket = "login:" + digest(me.name);
      const wait = await checkLimit(c, bucket);
      if (wait) return wait;
      const stored = (
        await c.query("SELECT secret FROM members WHERE id=$1", [me.id])
      ).rows[0];
      if (!(await matches(oldPassword, stored.secret)))
        return failure(c, bucket, "Current password is incorrect.", 403);
      await clearLimit(c, bucket);
      if (action === "newRecovery") {
        const recoveryCode = random();
        await c.query("UPDATE members SET recovery_hash=$1 WHERE id=$2", [
          digest(recoveryCode),
          me.id,
        ]);
        await c.query(
          "INSERT INTO events(actor,action) VALUES ($1,'generated a new recovery code')",
          [me.id],
        );
        return json({ recoveryCode });
      }
      const nextPassword = account.shape.password.parse(input.newPassword);
      if (nextPassword === oldPassword)
        throw new Problem("Choose a different password.");
      await c.query(
        "UPDATE members SET secret=$1,recovery_hash=NULL WHERE id=$2",
        [await hashPassword(nextPassword), me.id],
      );
      await c.query("DELETE FROM sessions WHERE member=$1", [me.id]);
      await c.query(
        "INSERT INTO events(actor,action) VALUES ($1,'changed their password and signed out everywhere')",
        [me.id],
      );
      const res = json({ signedOut: true, passwordChanged: true });
      res.cookies.delete("hub_session");
      return res;
    }
    if (action === "signOutOthers") {
      await c.query("DELETE FROM sessions WHERE member=$1 AND token<>$2", [
        me.id,
        digest(req.cookies.get("hub_session")!.value),
      ]);
      await c.query(
        "INSERT INTO events(actor,action) VALUES ($1,'signed out other sessions')",
        [me.id],
      );
      return json({ message: "Other sessions signed out." });
    }
    if (action === "memberAccess") {
      if (me.role !== "Admin")
        throw new Problem("Only admins can manage access.", 403);
      const memberId = integer.parse(input.memberId);
      const version = integer.parse(input.version);
      const operation = z
        .enum(["role", "suspend", "reactivate", "signOut"])
        .parse(input.operation);
      const target = (
        await c.query(
          "SELECT name,role,active,access_version FROM members WHERE id=$1 AND role<>'Admin' FOR UPDATE",
          [memberId],
        )
      ).rows[0];
      if (!target || memberId === me.id)
        throw new Problem("This account cannot be managed here.", 403);
      if (target.access_version !== version)
        throw new Problem("Access has changed. Refresh the team list.", 409);
      if (target.active === (operation === "reactivate"))
        throw new Problem("Refresh and check the account status.", 409);
      const role =
        operation === "role" ? assignable.parse(input.role) : target.role;
      if (operation === "role" && role === target.role)
        throw new Problem("Choose a different role.");
      await c.query(
        "UPDATE members SET role=$1, active=$2, access_version=access_version+1 WHERE id=$3",
        [role, operation !== "suspend", memberId],
      );
      await c.query("DELETE FROM sessions WHERE member=$1", [memberId]);
      const label = {
        role: "changed " + target.name + " from " + target.role + " to " + role,
        suspend: "suspended " + target.name,
        reactivate: "reactivated " + target.name,
        signOut: "signed out " + target.name + " on all devices",
      }[operation];
      await c.query("INSERT INTO events(actor,action) VALUES($1,$2)", [
        me.id,
        label,
      ]);
      return json({ message: "Access updated for " + target.name + "." });
    }
    if (me.role === "Viewer") throw new Problem("Read-only access.", 403);
    if (action === "editImage" || action === "deleteImage")
      return changeImage(c, me, input);
    if (action === "saveTemplate") {
      if (!["Admin","Reviewer"].includes(me.role)) throw new Problem("Reviewer access required.", 403);
      await requireEditorial(c);
      const t = z.object({
        id: integer.optional(), revision: integer.optional(),
        topic: z.string().trim().min(1).max(80),
        body: z.string().trim().max(1500).regex(/\p{Script=Devanagari}/u, "Include Hindi reply text."),
      }).parse(input);
      if (privateReply(t.body) || privateReply(t.topic) || (t.topic + t.body).includes("\0"))
        throw new Problem("Remove contact or booking details from the template.");
      const values = [t.topic, t.body, me.id];
      if (t.id) {
        const changed = await c.query(`UPDATE reply_templates SET topic=$1,body=$2,updated_by=$3,
          revision=revision+1 WHERE id=$4 AND revision=$5`, [...values,t.id,integer.parse(t.revision)]);
        if (!changed.rowCount) throw new Problem("Template changed. Refresh the workspace.", 409);
      } else {
        await c.query("INSERT INTO reply_templates(topic,body,updated_by) VALUES($1,$2,$3)", values);
      }
      await c.query("INSERT INTO events(actor,action) VALUES($1,$2)", [me.id,
        t.id ? "edited a Hindi reply template" : "created a Hindi reply template"]);
      return json({ message: "Reply template saved." });
    }
    if (action === "addCampaign" || action === "editCampaign") {
      if (!["Admin", "Reviewer"].includes(me.role))
        throw new Problem(
          "Only admins and reviewers can manage campaigns.",
          403,
        );
      const f = campaignFields.parse(input);
      if (f.ends < f.starts)
        throw new Problem("End date must be on or after the start date.");
      const values = [f.name, f.goal, f.starts, f.ends];
      let id: number;
      if (action === "addCampaign") {
        id = (await c.query(
          "INSERT INTO campaigns(name,goal,starts,ends) VALUES($1,$2,$3,$4) RETURNING id",
          values,
        )).rows[0].id;
      } else {
        id = integer.parse(input.id);
        const locked = await c.query(
          "SELECT 1 FROM campaigns WHERE id=$1 AND revision=$2 FOR UPDATE",
          [id, integer.parse(input.revision)],
        );
        if (!locked.rowCount)
          throw new Problem("Campaign changed. Refresh before editing.", 409);
        const outside = await c.query(
          `SELECT 1 FROM post_plans WHERE campaign=$1 AND
          (due AT TIME ZONE 'Asia/Kolkata')::date NOT BETWEEN $2::date AND $3::date LIMIT 1`,
          [id, f.starts, f.ends],
        );
        if (outside.rowCount)
          throw new Problem(
            "Keep all planned and shared posts inside the campaign dates.",
            409,
          );
        await c.query(
          "UPDATE campaigns SET name=$1,goal=$2,starts=$3,ends=$4,revision=revision+1 WHERE id=$5",
          [...values, id],
        );
      }
      if (input.links !== undefined) await saveCampaignLinks(c, id, input.links);
      await c.query("INSERT INTO events(actor,action) VALUES ($1,$2)", [
        me.id,
        (action === "addCampaign" ? "created campaign " : "edited campaign ") +
          f.name,
      ]);
      return json({ calendarSaved: true });
    }
    if (action === "deleteStation") {
      if (me.role !== "Admin")
        throw new Problem("Only admins can delete stations.", 403);
      const key = z.string().min(1).max(80).parse(input.station);
      const revision = integer.parse(input.revision);
      if (isBuiltInStation(key))
        throw new Problem("Built-in stations cannot be deleted.", 409);

      // The existing foreign keys protect all posts, replies and log revisions,
      // even if a teammate has saved work since the confirmation was opened.
      const removed = await c
        .query(
          "DELETE FROM stations WHERE station=$1 AND revision=$2 RETURNING name,code",
          [key, revision],
        )
        .catch((error: { code?: string }) => {
          if (error.code === "23503")
            throw new Problem(
              "This station has linked posts, replies, campaigns, records or images. Nothing was deleted. Refresh to see the latest work.",
              409,
            );
          throw error;
        });
      if (!removed.rowCount)
        throw new Problem(
          "Station changed or was deleted. Refresh the directory.",
          409,
        );
      const { name, code } = removed.rows[0];
      await c.query("INSERT INTO events(actor,action) VALUES($1,$2)", [
        me.id,
        "deleted station " + name + " (" + code + ")",
      ]);
      return json({ stationKey: stations[0] });
    }
    if (action === "addStation" || action === "editStation") {
      if (me.role !== "Admin")
        throw new Problem("Only admins can manage stations.", 403);
      const f = stationFields.parse(input);
      const adding = action === "addStation";
      const key = adding
        ? random()
        : z.string().min(1).max(80).parse(input.station);
      const values = [key, f.name, f.hindi, f.code];
      const result = adding
        ? await c.query(
            "INSERT INTO stations(station,name,hindi,code) VALUES($1,$2,$3,$4)",
            values,
          )
        : await c.query(
            "UPDATE stations SET name=$2,hindi=$3,code=$4,revision=revision+1 WHERE station=$1 AND revision=$5",
            [...values, integer.parse(input.revision)],
          );
      if (!result.rowCount)
        throw new Problem(
          "Station changed. Refresh before editing again.",
          409,
        );
      await c.query("INSERT INTO events(actor,action) VALUES ($1,$2)", [
        me.id,
        (adding ? "added station " : "edited station ") +
          f.name +
          " (" +
          f.code +
          ")",
      ]);
      return json({ stationKey: key });
    }
    if (action === "reviewSource") {
      if (me.role !== "Admin" && me.role !== "Reviewer")
        throw new Problem("A reviewer or admin must check the document.", 403);
      const { topic, revision, station } = z.strictObject({
        action: z.literal("reviewSource"), topic: z.string().min(1).max(80),
        revision: integer, station: z.string().min(1).max(80), confirm: z.literal(true),
      }).parse(input);
      if (!(await proofReady(c))) throw new Problem("Run local database setup first.", 409);
      // A station edit or Tracker import must not move the current revision during review.
      await c.query("SELECT 1 FROM stations WHERE station=$1 FOR UPDATE", [station]);
      const e = (await c.query(
        `SELECT l.*,to_jsonb(p) AS proof FROM station_log l
         LEFT JOIN station_proof p USING(topic,revision)
         WHERE l.topic=$1 AND l.station=$2 ORDER BY l.revision DESC LIMIT 1`,
        [topic, station],
      )).rows[0];
      if (!e || e.revision !== revision || !readyForReview(e))
        throw new Problem("Review the latest checked revision with complete source details.", 409);
      if (e.author === me.id || e.actor === me.id)
        throw new Problem("Another team member must review this source.", 403);
      const result = await c.query(
        `UPDATE station_proof SET reviewer=$3, reviewed_at=clock_timestamp()
         WHERE topic=$1 AND revision=$2 AND reviewer IS NULL`, [topic,revision,me.id],
      );
      if (!result.rowCount) throw new Problem("This source already has a review.", 409);
      await c.query("INSERT INTO events(actor,action) VALUES($1,$2)",
        [me.id, "independently reviewed station source · " + station + " · v" + revision]);
      return json({ stationKey: station });
    }
    if (action === "addTopic" || action === "editTopic") {
      const f = logFields.parse(input);
      const adding = action === "addTopic";
      const key = z.string().min(1).max(80).parse(input.station);
      const name = await stationName(c, key);
      const topic = adding
        ? random()
        : z.string().min(1).max(80).parse(input.topic);
      let follow = f.follow_up ?? null;
      let author = me.id,
        revision = 1;
      if (!adding) {
        const last = (
          await c.query(
            "SELECT author,revision,kind,to_jsonb(station_log)->'tracker'->>'operation' AS operation,to_char(follow_up,'YYYY-MM-DD') AS follow_up FROM station_log WHERE topic=$1 AND station=$2 ORDER BY revision DESC LIMIT 1",
            [topic, key],
          )
        ).rows[0];
        if (!last || last.operation === "Archive" || last.revision !== integer.parse(input.revision))
          throw new Problem(
            "This record changed. Refresh before editing again.",
            409,
          );
        if (last.author !== me.id && me.role === "Creator")
          throw new Problem(
            "Only the author, reviewers or admins can update this record.",
            403,
          );
        if (last.kind !== f.kind)
          throw new Problem("Record type cannot be changed.");
        // A client predating reminders must not silently delete one.
        if (f.follow_up === undefined) follow = last.follow_up;
        author = last.author;
        revision = last.revision + 1;
      }
      if (!(stages[f.kind] as readonly string[]).includes(f.status))
        throw new Problem("Choose a valid status for this record.");
      if (isClosed(f.status)) follow = null;
      if (f.source_checked && (f.evidence === "None" || !f.document_date ||
          f.document_date > indiaDay(Date.now())))
        throw new Problem("Check a dated document before marking it as reviewed.");
      if (f.evidence === "None") {
        if (f.source || f.reference || f.document_date)
          throw new Problem("Select the document type first.");
        if (f.kind === "Project" && f.status !== "Proposed")
          throw new Problem(
            "Add a dated official notice or RTI reply for this project status.",
          );
      } else if (!f.document_date || !(f.source || f.reference)) {
        throw new Problem(
          "Add the document date and its reference number or HTTPS link.",
        );
      }
      await c.query(
        `INSERT INTO station_log(topic,revision,station,author,actor,kind,title,status,notes,evidence,reference,source,document_date,follow_up,source_checked)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [
          topic,
          revision,
          key,
          author,
          me.id,
          f.kind,
          f.title,
          f.status,
          f.notes,
          f.evidence,
          f.reference,
          f.source,
          f.document_date,
          follow,
          f.source_checked,
        ],
      );
      await saveProof(c, topic, revision, f);
      await c.query("INSERT INTO events(actor,action) VALUES($1,$2)", [
        me.id,
        (adding ? "added " : "updated ") +
          name +
          " · " +
          f.title +
          " · " +
          f.status,
      ]);
      return json({ stationKey: key, topic });
    }
    async function record(id: number, label: string) {
      await c.query("INSERT INTO events(actor,item,action) VALUES($1,$2,$3)", [
        me.id,
        id,
        label,
      ]);
      return json({ id });
    }
    if (action === "create" || action === "edit") {
      const d = draft.parse(input.draft);
      await stationName(c, d.station);
      if (d.kind === "Reply" && !d.incoming)
        throw new Problem("Paste the original comment first.");
      const values = [
        d.kind,
        d.platform,
        d.station,
        d.title,
        d.category,
        d.body,
        d.kind === "Reply" ? d.incoming : "",
        d.source,
        me.id,
      ];
      if (d.facebook_comment && (d.kind !== "Reply" || d.platform !== "Facebook"))
        throw new Problem("A Facebook comment requires a Facebook reply.");
      if (d.facebook_comment) {
        await checkComment(c, d.facebook_comment, d.incoming);
        if (privateReply(d.body)) throw new Problem("Remove private contact details from this reply.");
      }
      if (action === "create") {
        const id = (
          await c.query(
            "INSERT INTO items(kind,platform,station,title,category,body,incoming,source,author,facebook_comment) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id",
            [...values, d.facebook_comment ?? null],
          )
        ).rows[0].id;
        await bindSource(c, id, d.station, d.source, d.sourceRef, false);
        if (d.images?.length || d.mediaPlan)
          await setImages(c, id, d.kind, d.station, d.images ?? [], d.mediaPlan, me);
        return record(id, "drafted a " + d.kind.toLowerCase());
      }
      const id = integer.parse(input.id);
      const saved = await c.query(
        "UPDATE items SET kind=$1,platform=$2,station=$3,title=$4,category=$5,body=$6,incoming=$7,source=$8,revision=revision+1,updated=now(),state='Draft' WHERE author=$9 AND id=$10 AND revision=$11 AND kind=$1 AND facebook_comment IS NOT DISTINCT FROM $12 AND (facebook_comment IS NULL OR (platform=$2 AND incoming=$7)) AND (version_group IS NULL OR (platform=$2 AND station=$3)) AND state IN ('Draft','Changes')",
        [...values, id, integer.parse(input.revision), d.facebook_comment ?? null],
      );
      if (!saved.rowCount)
        throw new Problem(
          "Only the writer may edit a current draft or returned item. Refresh to check.",
          409,
        );
      await bindSource(c, id, d.station, d.source, d.sourceRef, true);
      if (d.images !== undefined)
        await setImages(c, id, d.kind, d.station, d.images, d.mediaPlan, me);
      else if (
        (await c.query("SELECT 1 FROM item_media WHERE item=$1", [id])).rowCount
      )
        throw new Problem("Refresh the editor to review attached images.", 409);
      return record(id, "edited a draft");
    }
    const id = integer.parse(input.id);
    const row = (
      await c.query("SELECT * FROM items WHERE id=$1 FOR UPDATE", [id])
    ).rows[0];
    if (!row || row.revision !== input.revision)
      throw new Problem("This item has changed. Refresh the workspace.", 409);
    if (row.comment_blocked && !(action === "shared" && row.facebook_delivery === "Unconfirmed"))
      throw new Problem("This reply is paused. Check moderation in Comments.", 409);
    if (row.kind === "Post" && row.platform === "Facebook" &&
      (await c.query("SELECT 1 FROM facebook_schedules WHERE item=$1 AND status='Scheduled'", [id])).rowCount)
      throw new Problem("Ask an admin to cancel Facebook scheduling before changing this post.", 409);
    const reviewer = ["Admin", "Reviewer"].includes(me.role);
    if (action === "decideSource") {
      if (!reviewer) throw new Problem("Reviewer access required.", 403);
      const result = await decideSource(c, row, me, input);
      await record(id, result.label);
      return json({ id: result.id });
    }
    if (action === "assignReviewer") {
      if (!reviewer) throw new Problem("Reviewer access required.", 403);
      await requireEditorial(c);
      if (row.state !== "In review") throw new Problem("This item is no longer in review.", 409);
      const next = integer.nullable().parse(input.reviewer);
      if (next === row.author) throw new Problem("The writer cannot review this item.");
      if (next !== null && !(await c.query(
        "SELECT 1 FROM members WHERE id=$1 AND active AND role IN ('Admin','Reviewer') FOR SHARE NOWAIT",
        [next],
      )).rowCount) throw new Problem("Choose an active reviewer or admin.");
      await c.query("UPDATE items SET reviewer_id=$2,revision=revision+1 WHERE id=$1", [id,next]);
      return record(id, next === null ? "cleared the reviewer" : "assigned reviewer #" + next);
    }
    if (action === "createVersions") {
      if (!canAdapt(row, me))
        throw new Problem(
          "Only the writer or a reviewer of approved or shared posts can create versions.",
          403,
        );
      const targets = z
        .array(draft.pick({ platform: true, body: true, images: true, mediaPlan: true }).strict())
        .min(1)
        .max(2)
        .parse(input.targets);
      if (
        new Set([row.platform, ...targets.map((t) => t.platform)]).size !==
        targets.length + 1
      )
        throw new Problem("Select each new platform only once.");
      const sourcePhotos = (await c.query(
        `SELECT a.media_id AS id, m.revision, COALESCE(a.version_alt,m.alt) AS alt
         FROM item_media a JOIN media m ON m.id=a.media_id
         WHERE a.item=$1 ORDER BY position FOR SHARE OF a,m`, [id])).rows;
      const originals = sourcePhotos.map(m => m.id);
      const inherited = Object.fromEntries(sourcePhotos.map(m => [m.id,
        {revision:m.revision, alt:m.alt, rights:"Pending" as const, credit:""}]));
      const group = row.version_group ?? id;
      if (!row.version_group)
        await c.query(
          "UPDATE items SET version_group=id, revision=revision+1 WHERE id=$1",
          [id],
        );
      // Keep insert order stable across requests. The unique index arbitrates concurrent saves.
      targets.sort(
        (a, b) => platforms.indexOf(a.platform) - platforms.indexOf(b.platform),
      );
      const ids: number[] = [];
      for (const target of targets) {
        const created = await c.query(
          `INSERT INTO items(kind,platform,station,title,category,body,source,author,version_group)
           VALUES('Post',$1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
          [
            target.platform,
            row.station,
            row.title,
            row.category,
            target.body,
            row.source,
            me.id,
            group,
          ],
        );
        const nextId = created.rows[0].id;
        if (await sourcesReady(c))
          await c.query(`INSERT INTO item_sources(item,topic,revision)
            SELECT $1,topic,revision FROM item_sources WHERE item=$2`, [nextId,id]);
        ids.push(nextId);
        const order = target.images ?? originals;
        if (order.length !== originals.length || order.some(k => !originals.includes(k)))
          throw new Problem("A new version must start with this post’s images.",409);
        await setImages(c,nextId,"Post",row.station,order,target.mediaPlan ?? inherited,me);
        await c.query(
          "INSERT INTO events(actor,item,action) VALUES($1,$2,$3)",
          [
            me.id,
            nextId,
            "created a " + target.platform + " draft from " + row.platform,
          ],
        );
      }
      return json({ id: ids[0], ids });
    }
    if (action === "planPost" || action === "unplanPost") {
      if (row.kind !== "Post" || row.state === "Shared")
        throw new Problem("Only unshared posts can be planned.", 409);
      const previous = (
        await c.query("SELECT assignee FROM post_plans WHERE item=$1", [id])
      ).rows[0];
      if (
        !reviewer &&
        (me.id !== row.author || (previous && previous.assignee !== me.id))
      )
        throw new Problem("You cannot change this plan.", 403);
      let label = "removed the posting plan";
      if (action === "unplanPost") {
        if (!previous) throw new Problem("This post is not planned.", 409);
        await c.query("DELETE FROM post_plans WHERE item=$1", [id]);
      } else {
        const f = planFields.parse(input);
        if (!reviewer && f.assignee !== me.id)
          throw new Problem(
            "Only admins and reviewers can assign teammates.",
            403,
          );
        const member = (
          await c.query(
            "SELECT name FROM members WHERE id=$1 AND active AND role <> 'Viewer' FOR KEY SHARE",
            [f.assignee],
          )
        ).rows[0];
        if (!member)
          throw new Problem("Select an active team member with write access.");
        if (f.campaign !== null) {
          const valid = await c.query(
            "SELECT 1 FROM campaigns WHERE id=$1 AND $2::date BETWEEN starts AND ends FOR SHARE",
            [f.campaign, f.day],
          );
          if (!valid.rowCount)
            throw new Problem("Choose a date inside the campaign period.");
        }
        await c.query(
          `INSERT INTO post_plans(item,due,assignee,campaign) VALUES($1,$2::timestamp AT TIME ZONE 'Asia/Kolkata',$3,$4)
          ON CONFLICT (item) DO UPDATE SET due=excluded.due,assignee=excluded.assignee,campaign=excluded.campaign`,
          [id, f.day + " " + f.time, f.assignee, f.campaign],
        );
        label = "planned for " + f.day + " " + f.time + " IST · " + member.name;
      }
      await c.query("UPDATE items SET revision=revision+1 WHERE id=$1", [id]);
      await c.query("INSERT INTO events(actor,item,action) VALUES($1,$2,$3)", [
        me.id,
        id,
        label,
      ]);
      return json({ calendarSaved: true });
    }
    let state = "",
      note = "",
      link = "";
    if (
      (action === "reopenReply" && canReopenFacebookReply(row, me)) ||
      (action === "reopenPost" && canReopenPost(row, me))
    ) {
      state = "Draft";
    } else if (action === "submit" && row.state === "Draft" && me.id === row.author) {
      await checkLinkedSource(c, row);
      if (row.category === "Official update" && !row.source)
        throw new Problem(
          "Add a source link before submitting an official update.",
        );
      if (row.kind === "Post") await checkMediaReview(c, row);
      state = "In review";
    } else if (
      ["approve", "return"].includes(action) &&
      row.state === "In review" &&
      reviewer &&
      (!row.reviewer_id || row.reviewer_id === me.id) &&
      me.id !== row.author
    ) {
      if (action === "approve") {
        await checkLinkedSource(c, row);
        if (row.category === "Official update" && input.verified !== true)
          throw new Problem("Check the source before approving.");
        if (row.kind === "Post") await checkMediaReview(c, row);
        state = "Approved";
      } else {
        note = z.string().trim().min(1).max(600).parse(input.note);
        state = "Changes";
      }
    } else if (
      action === "shared" &&
      row.state === "Approved" &&
      (reviewer || me.id === row.author)
    ) {
      link = url.parse(input.link);
      if (row.platform === "X") {
        const post = xPostLink(link);
        if (!post) throw new Problem("Paste a public X post link, including /status/ and its numeric ID.");
        link = post.url;
      }
      const host = new URL(link).hostname;
      const domain =
        row.platform === "X" ? "x.com" : row.platform.toLowerCase() + ".com";
      if (host !== domain && !host.endsWith("." + domain))
        throw new Problem("Use a link from " + domain + ".");
      if (await sourcesReady(c)) {
        const original = (await c.query(`SELECT i.permalink FROM source_decisions d
          JOIN items i ON i.id=d.item WHERE d.correction=$1`, [id])).rows[0];
        if (original?.permalink && new URL(original.permalink).href === new URL(link).href)
          throw new Problem("Use a separate public link for the correction.");
      }
      if(row.facebook_delivery==="Unconfirmed")
        await c.query("UPDATE facebook_schedules SET status='Recorded',updated=clock_timestamp() WHERE item=$1 AND status='Unconfirmed'",[id]);
      state = "Shared";
    } else
      throw new Problem(
        "This action requires the appropriate role, author and review state.",
        403,
      );
    await c.query(
      "UPDATE items SET state=$2,note=$3,permalink=$4,facebook_delivery=NULL,revision=revision+1,updated=now() WHERE id=$1",
      [id, state, note, link],
    );
    return record(
      id,
      (
        {
          reopenPost: "withdrew approval to revise a post",
          reopenReply: "withdrew approval to revise a Facebook reply",
          submit: "submitted for review",
          approve: "approved",
          return: "requested changes",
          shared: "recorded a shared link",
        } as Record<string, string>
      )[action],
    );
  });
}
