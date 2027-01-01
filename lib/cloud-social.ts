import { productionHost } from "./hosting.mjs";
import type { PoolClient } from "pg";
import type { Member } from "./desk";

const inbox = new Set([
  "facebookCampaignLink",
  "facebookDraftBatch",
  "facebookModerate",
  "facebookAuthorReview",
  "facebookInboxSeen",
  "facebookAssignComment",
  "facebookOwnComment",
]);
const reads = new Set([
  "facebookCheck",
  "facebookSync",
  "facebookAnalytics",
  "facebookComments",
  "facebookCheckReply",
  "facebookReadReplies",
  "facebookCheckBatch",
  "facebookClassify",
]);

export function pageSettings(env = process.env) {
  const id = env.ANRVS_FB_PAGE_ID;
  const ready =
    !!productionHost(env) &&
    env.ANRVS_FACEBOOK_READS === "1" &&
    /^[a-f0-9]{64}$/i.test(env.ANRVS_SOCIAL_KEY ?? "") &&
    /^\d{1,32}$/.test(id ?? "");
  return {
    ready,
    setupPage: ready && /^[!-~]{10,16384}$/.test(env.ANRVS_FB_USER_TOKEN ?? "") ? id : undefined,
  };
}

// Keep setup credentials out of browsers. Only return a command to the server-side dispatcher.
export function cloudCommand(
  input: Record<string, unknown>,
  role: Member["role"],
  env = process.env,
) {
  if (!productionHost(env) || typeof input.action !== "string" || "token" in input) return null;
  const admin = role === "Admin";
  if (input.action === "facebookDisconnect") return admin ? input : null;
  const { ready, setupPage } = pageSettings(env);
  if (!ready || input.pageId !== env.ANRVS_FB_PAGE_ID) return null;
  if (inbox.has(input.action)) return input; // existing per-action role and revision guards still apply
  if (!admin) return null;
  if (reads.has(input.action)) return input;
  if (setupPage && (input.action === "facebookFindById" || input.action === "facebookConnectById"))
    return {
      action: input.action,
      pageId: setupPage,
      revision: input.revision,
      token: env.ANRVS_FB_USER_TOKEN,
    };
  return null;
}

export function expiry(ms: unknown, now: number) {
  const value = Number(ms);
  if (!Number.isSafeInteger(value) || value <= 0 || value > 8.64e15)
    return { label: "Expiry unknown" };
  return {
    label:
      value <= now ? "Expired" : value - now <= 7 * 86400000 ? "Expires within 7 days" : "Expiry",
    until: new Date(value).toISOString(),
  };
}

export async function usage(c: PoolClient, day: string, limit: number) {
  const rows = (
    await c.query(
      `SELECT ($1::date-i)::text AS day, coalesce(calls,0) AS calls
    FROM generate_series(6,0,-1) i LEFT JOIN gemini_daily_usage ON day=$1::date-i ORDER BY i DESC`,
      [day],
    )
  ).rows;
  return { limit, days: rows as { day: string; calls: number }[] };
}

export async function health(c: PoolClient, now: number) {
  const row = (
    await c.query(`SELECT f.page_id,f.status, f.synced AS fb_sync,
    i.snapshot IS NOT NULL AS ig, i.snapshot->>'expires' AS ig_until,i.snapshot->>'synced' AS ig_sync,
    x.snapshot IS NOT NULL AS x,x.snapshot#>>'{account,expires}' AS x_until,x.snapshot->>'synced' AS x_sync
    FROM facebook_connection f CROSS JOIN instagram_connection i CROSS JOIN x_connection x
    WHERE f.slot=1 AND i.slot=1 AND x.slot=1`)
  ).rows[0];
  const fbDate = process.env.ANRVS_FB_EXPIRES_AT;
  const manual =
    fbDate && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(fbDate) ? Date.parse(fbDate) : NaN;
  return [
    {
      name: "Facebook",
      status:
        row.page_id && row.page_id !== process.env.ANRVS_FB_PAGE_ID
          ? "Check Page settings"
          : row.status,
      sync: row.fb_sync,
      access: row.page_id ? expiry(manual, now) : null,
    },
    {
      name: "Instagram",
      status: row.ig
        ? process.env.ANRVS_INSTAGRAM_READS === "1"
          ? "Saved connection"
          : "Reads off"
        : "Disconnected",
      sync: row.ig_sync,
      access: row.ig ? expiry(row.ig_until, now) : null,
    },
    {
      name: "X",
      status: row.x
        ? process.env.ANRVS_X_READS === "1"
          ? "Saved connection"
          : "Reads off"
        : "Disconnected",
      sync: row.x_sync,
      access: row.x ? expiry(row.x_until, now) : null,
    },
  ];
}
