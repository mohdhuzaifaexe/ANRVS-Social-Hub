import { blocked, ignored, privateReply as containsContact, reasonFor, reviewReason } from "./moderation.mjs";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
} from "node:crypto";
import type { AnalyticsSnapshot, InsightPeriod, PageValue } from "./analytics";
import https from "node:https";
import type { PoolClient } from "pg";
import { z } from "zod";
import type {
  FacebookPost,
  FacebookComment,
  CommentThread,
  Member,
} from "./desk";

export class PageError extends Error {
  readonly status: number;
  readonly denied: boolean;
  constructor(message: string, status = 400, denied = false) {
    super(message);
    this.status = status;
    this.denied = denied;
  }
}

export const hasKey = () =>
  /^[0-9a-f]{64}$/i.test(process.env.ANRVS_SOCIAL_KEY ?? "");
function key() {
  if (!hasKey())
    throw new PageError(
      "Missing local connection key. Restart with START.cmd or configure the server key.",
      503,
    );
  return Buffer.from(process.env.ANRVS_SOCIAL_KEY!, "hex");
}
export function sealPageToken(id: string, token: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from("facebook:" + id));
  const bytes = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), bytes]);
}
function unseal(id: string, bytes: Buffer) {
  const local = key();
  try {
    const decipher = createDecipheriv(
      "aes-256-gcm",
      local,
      bytes.subarray(0, 12),
    );
    decipher.setAAD(Buffer.from("facebook:" + id));
    decipher.setAuthTag(bytes.subarray(12, 28));
    return Buffer.concat([
      decipher.update(bytes.subarray(28)),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new PageError(
      "Local key does not match. Restore the original key or reconnect this Page.",
      409,
      true,
    );
  }
}
const idSchema = z.string().regex(/^\d{1,32}$/);
const pageSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1).max(512),
});
const credential = z
  .string()
  .trim()
  .regex(/^[!-~]{10,16384}$/);
const grantSchema = pageSchema.extend({ access_token: z.string().optional() });
const listSchema = z.object({
  data: z.array(grantSchema),
  paging: z
    .object({
      next: z.string().optional(),
      cursors: z.object({ after: z.string().optional() }).optional(),
    })
    .optional(),
});
const transient = () =>
  new PageError(
    "Could not verify Facebook access. Check the network and try again.",
    502,
  );

function readGraph(
  path: string,
  fields: string,
  token: string,
  deadline: number,
  after?: string,
  period?: InsightPeriod,
): Promise<unknown> {
  const insight =
    /^\d{1,32}\/insights$/.test(path) &&
    (fields === "page_media_view" ||
      fields === "page_total_media_view_unique") &&
    (period === "week" || period === "days_28");
  const feed = /^\d{1,32}\/published_posts$/.test(path);
  const comments = /^\d{1,32}(?:_\d{1,32})?\/comments$/.test(path);
  if (
    !feed &&
    !insight &&
    !comments &&
    path !== "me" &&
    path !== "me/accounts" &&
    path !== "me/permissions"
  )
    postId.parse(path);
  const url = new URL("https://graph.facebook.com/v27.0/" + path);
  if (insight && period) {
    url.searchParams.set("metric", fields);
    url.searchParams.set("period", period);
  } else url.searchParams.set("fields", fields);
  if (path === "me/accounts") url.searchParams.set("limit", "100");
  if (feed) url.searchParams.set("limit", "25");
  if (comments) {
    url.searchParams.set("limit", "50");
    if (fields !== replyFields && fields !== previewFields) {
      url.searchParams.set("filter", "toplevel");
      url.searchParams.set("order", "reverse_chronological");
    }
  }
  if (after) url.searchParams.set("after", after);
  const secret = process.env.META_APP_SECRET;
  if (secret)
    url.searchParams.set(
      "appsecret_proof",
      createHmac("sha256", secret).update(token).digest("hex"),
    );
  // Use a fixed origin, no redirects, no framework fetch cache or logging of provider payloads.
  return new Promise((resolve, reject) => {
    const ms = deadline - Date.now();
    if (ms <= 0) return reject(transient());
    const fail = () => reject(transient());
    const req = https.get(
      url,
      {
        headers: {
          Authorization: "Bearer " + token,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(ms),
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("error", fail);
        res.on("data", (part: Buffer) => {
          size += part.length;
          if (size > 2500000) {
            fail();
            res.destroy();
            return;
          }
          chunks.push(part);
        });
        res.on("end", () => {
          try {
            const payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
            if (res.statusCode !== 200 || payload?.error) {
              const code = payload?.error?.code;
              if (res.statusCode === 429)
                return reject(new PageError("Facebook is limiting requests. Try again later.", 429));
              if (code === 190 || code === 102 || res.statusCode === 401)
                return reject(
                  new PageError(
                    "Meta rejected this token. Generate a fresh user token and reconnect.",
                    400,
                    true,
                  ),
                );
              if (
                code === 10 ||
                code === 283 ||
                code === 200 ||
                code === 100 ||
                res.statusCode === 403
              )
                return reject(
                  new PageError(
                    "Check the app permissions and your access to the selected Facebook Page.",
                    403,
                    true,
                  ),
                );
              return fail();
            }
            resolve(payload);
          } catch {
            fail();
          }
        });
      },
    );
    req.on("error", fail);
  });
}
type ReadGraph = typeof readGraph;
async function pages(
  token: string,
  read: ReadGraph,
  deadline: number,
  target?: string,
) {
  const result: { id: string; name: string }[] = [];
  let after: string | undefined;
  for (let n = 0; n < 10; n++) {
    const val = listSchema.safeParse(
      await read(
        "me/accounts",
        target ? "id,name,access_token" : "id,name",
        token,
        deadline,
        after,
      ),
    );
    if (!val.success) throw transient();
    for (const page of val.data.data) {
      if (target === page.id) {
        const access = credential.safeParse(page.access_token);
        if (!access.success)
          throw new PageError(
            "No Page token was granted. Check Page access and permissions.",
            403,
          );
        return { result, access: access.data };
      }
      if (!target) result.push({ id: page.id, name: page.name });
    }
    if (!val.data.paging?.next) break;
    const next = val.data.paging.cursors?.after;
    if (!next || next === after || n === 9)
      throw new PageError(
        "Limit the Facebook authorization to the Samiti Page and try again.",
      );
    after = next;
  }
  if (target)
    throw new PageError(
      "The selected Page is no longer listed. Find Pages again.",
      409,
    );
  if (!result.length)
    throw new PageError(
      "No Pages found. Try Connect by Page ID or check your Facebook permissions.",
    );
  return { result, access: null };
}
async function verify(
  id: string,
  access: string,
  read: ReadGraph,
  deadline: number,
) {
  const data = pageSchema.safeParse(
    await read("me", "id,name", access, deadline),
  );
  if (!data.success) throw transient();
  if (data.data.id !== id)
    throw new PageError(
      "Page identity mismatch. Check access and reconnect.",
      409,
      true,
    );
  return data.data.name;
}
// A managed Page can be absent from /me/accounts. Never trust a name or
// credential supplied by the browser as proof of Page access.
async function directPage(
  id: string,
  userToken: string,
  read: ReadGraph,
  deadline: number,
) {
  const response = grantSchema.safeParse(
    await read(id, "id,name,access_token", userToken, deadline),
  );
  if (!response.success) throw transient();
  if (response.data.id !== id)
    throw new PageError("Facebook returned a different Page ID.", 409);
  const access = credential.safeParse(response.data.access_token);
  if (!access.success || access.data === userToken)
    throw new PageError(
      "No Page token was granted. Check the Page ID, your Page access and app permissions.",
      403,
    );
  const name = await verify(id, access.data, read, deadline);
  return { name, access: access.data };
}

const postFields = "id,message,created_time,permalink_url,full_picture";
const metricFields = {
  reactions: "reactions.limit(0).summary(total_count)",
  comments: "comments.limit(0).summary(true)",
  shares: "shares",
} as const;
const postId = z.string().regex(/^\d{1,32}(_\d{1,32})?$/);
const totals = z.number().int().nonnegative().safe().nullish();
const summary = z
  .object({
    summary: z.object({ total_count: totals }).nullish(),
  })
  .nullish();
const metrics = z.object({
  id: postId,
  reactions: summary,
  comments: summary,
  shares: z.object({ count: totals }).nullish(),
});
const metricList = z.object({ data: z.array(metrics).max(25) });
const published = z.object({
  data: z
    .array(
      metrics.extend({
        message: z.string().max(100000).nullish(),
        created_time: z.union([z.string(), z.number()]),
        permalink_url: z.string().nullish(),
        full_picture: z.string().nullish(),
      }),
    )
    .max(25),
});

function safeLink(value: string | null | undefined, photo = false) {
  if (!value || value.length > 8192) return null;
  try {
    const url = new URL(value);
    const host = photo ? "fbcdn.net" : "facebook.com";
    if (
      url.protocol !== "https:" ||
      url.port ||
      url.username ||
      url.password ||
      !(url.hostname === host || url.hostname.endsWith("." + host))
    )
      return null;
    if (
      Array.from(url.searchParams.keys()).some((k) =>
        /access_token|appsecret_proof/i.test(k),
      )
    )
      return null;
    url.hash = "";
    return url.href;
  } catch {
    return null;
  }
}

async function publishedPosts(
  id: string,
  token: string,
  read: ReadGraph,
  deadline: number,
  page?: { after?: string; more?: boolean; next?: string },
) {
  const path = id + "/published_posts";
  const load = (fields: string) =>
    read(path, fields, token, deadline, page?.after);
  let body: unknown;
  let separate = false;
  try {
    body = await load([postFields, ...Object.values(metricFields)].join(","));
  } catch (e) {
    if (!(e instanceof PageError) || e.status !== 403) throw e;
    // Confirm basic read access before trying any optional fields again.
    body = await load(postFields);
    separate = true;
  }
  const parsed = published.safeParse(body);
  if (!parsed.success) throw transient();
  if (page) {
    // Never request paging.next or persist a provider cursor. Only pass the
    // cursor to the established published_posts endpoint within this refresh.
    const paging = z
      .object({
        paging: z
          .object({
            next: z.string().optional(),
            cursors: z.object({ after: z.string().optional() }).optional(),
          })
          .nullish(),
      })
      .safeParse(body);
    page.more = !paging.success || !!paging.data.paging?.next;
    const after = paging.success
      ? paging.data.paging?.cursors?.after
      : undefined;
    if (
      page.more &&
      after &&
      after.length <= 4096 &&
      !/\s/.test(after) &&
      !after.includes(token)
    )
      page.next = after;
  }
  const unique = new Map<string, FacebookPost>();
  for (const item of parsed.data.data) {
    if (item.id.includes("_") && !item.id.startsWith(id + "_"))
      throw transient();
    const t = item.created_time;
    const date = new Date(
      typeof t === "number" || /^\d+$/.test(t) ? Number(t) * 1000 : t,
    );
    if (!Number.isFinite(date.valueOf())) throw transient();
    const post: FacebookPost = {
      id: item.id,
      text: (item.message ?? "").replaceAll("\u0000", "").trim(),
      published: date.toISOString(),
      link:
        safeLink(item.permalink_url) ??
        "https://www.facebook.com/" + id + "/posts/" + item.id.split("_").pop(),
      photo: safeLink(item.full_picture, true),
      reactions: item.reactions?.summary?.total_count ?? null,
      comments: item.comments?.summary?.total_count ?? null,
      shares: item.shares?.count ?? null,
    };
    // Do not persist a credential even if a provider echoes one into an accepted field.
    if (JSON.stringify(post).includes(token)) throw transient();
    unique.set(post.id, post);
  }

  if (separate && unique.size) {
    // One extra request per metric at most, never per post. All share the
    // original deadline. Concurrent responses can contain different posts.
    const keys = Object.keys(metricFields) as (keyof typeof metricFields)[];
    await Promise.all(
      keys.map(async (key) => {
        let response: unknown;
        try {
          response = await load("id," + metricFields[key]);
        } catch (e) {
          if (e instanceof PageError && (e.status === 403 || e.status === 502))
            return;
          throw e;
        }
        const parsed = metricList.safeParse(response);
        if (!parsed.success) return;
        for (const item of parsed.data.data) {
          const post = unique.get(item.id);
          if (!post) continue;
          const count =
            key === "shares"
              ? item.shares?.count
              : item[key]?.summary?.total_count;
          if (count != null) post[key] = count;
        }
      }),
    );
  }
  return Array.from(unique.values()).sort((a, b) =>
    b.published.localeCompare(a.published),
  );
}

// A separate, explicit read for one cached comment. Never persist the reply
// payload, names, actor IDs or paging URLs. Missing authors prove nothing.
const replyFields = "from{id},is_private";
const previewFields = "from{id},is_private,message";
const replyList = z.object({
  paging: z.object({ next: z.string().optional() }).optional(),
  data: z
    .array(
      z.object({
        from: z.object({ id: idSchema.nullish() }).nullish(),
        is_private: z.boolean().nullish(),
        message: z.string().nullish(),
      }),
    )
    .max(50),
});
async function probeReplies(
  id: string,
  comment: string,
  access: string,
  read: ReadGraph,
  deadline: number,
  requireComplete = false,
) {
  try {
    const result = replyList.safeParse(
      await read(comment + "/comments", replyFields, access, deadline),
    );
    if (!result.success) throw transient();
    // A partial list can establish a match, but cannot establish its absence.
    const complete = !result.data.paging?.next &&
      result.data.data.length < 50 &&
      !result.data.data.some((r) => !r.from?.id && r.is_private !== true);
    if (requireComplete && !complete)
      throw new PageError(
        "Incomplete reply list. Check on Facebook and use manual sharing.",
        409,
      );
    return {
      checked: new Date().toISOString(),
      complete,
      found: result.data.data.some(
        (r) => r.from?.id === id && r.is_private !== true,
      ),
    };
  } catch (e) {
    if (
      e instanceof PageError &&
      (e.status === 409 || e.status === 429 || (e.denied && e.status === 400))
    )
      throw e;
    throw new PageError(
      "Could not verify this reply. Open View comment and check Facebook. Any previous result is unchanged.",
      e instanceof PageError && e.status === 403 ? 403 : 502,
    );
  }
}

// Compare in memory only. Do not persist an actor ID, name or per-visitor hash.
const actorField = z.object({ id: idSchema }).catch({ id: "" }).optional();
function profileKey(page: string, profile: string) {
  return createHmac("sha256", key())
    .update("inbox-profile:" + page + ":" + profile)
    .digest("hex");
}
function selfMatch(page: string, profile: string | null, actor?: string) {
  if (!actor) return;
  if (actor === page) return "Page" as const;
  if (profile && profileKey(page, actor) === profile) return "Profile" as const;
}

const commentList = z.object({
  data: z
    .array(
      z.object({
        from: actorField,
        id: postId,
        message: z.string().max(100000).nullish(),
        created_time: z.union([z.string(), z.number()]),
      }),
    )
    .max(50),
});

// Only request the actor ID for comparison. Ignore all paging URLs.
async function readComments(
  page: string,
  profile: string | null,
  post: string,
  access: string,
  read: ReadGraph,
  deadline: number,
) {
  let body: unknown;
  try {
    const path = post + "/comments";
    const fields = "id,message,created_time";
    try {
      body = await read(path, fields + ",from{id}", access, deadline);
    } catch (error) {
      // Some connections allow the comment body but not the extra field.
      if (!(error instanceof PageError) || error.status !== 403) throw error;
      body = await read(path, fields, access, deadline);
    }
  } catch (e) {
    if (!(e instanceof PageError)) throw e;
    if (e.status === 403)
      throw new PageError(
        "Meta denied comment access. Check pages_read_user_content, reconnect by Page ID and check that this post is still available.",
        403,
      );
    if (e.denied) throw e;
    throw new PageError(
      "Comment sync failed. Check the connection and retry.",
      502,
    );
  }
  const parsed = commentList.safeParse(body);
  if (!parsed.success) throw transient();
  const unique = new Map<string, FacebookComment>();
  for (const row of parsed.data.data) {
    const time = row.created_time;
    const created = new Date(
      typeof time === "number" || /^\d+$/.test(time)
        ? Number(time) * 1000
        : time,
    );
    const text = (row.message ?? "").replaceAll("\u0000", "").trim();
    if (!Number.isFinite(created.valueOf()) || text.includes(access))
      throw transient();
    // Conservative whole-message suppression, before writing any text to the DB.
    const hidden = containsContact(text);
    const truncated = !hidden && text.length > 3000;
    const actor = row.from?.id;
    const own = selfMatch(page, profile, actor) ?? unique.get(row.id)?.own;
    const comment: FacebookComment = {
      ...(own ? { own } : { authorUnknown: !actor }),
      id: row.id,
      created: created.toISOString(),
      hidden,
      truncated,
      text: own ? "" : hidden
        ? "[Possible phone, PNR or email hidden]"
        : truncated
          ? text.slice(0, 2999).replace(/[\uD800-\uDBFF]$/, "") + "…"
          : text,
    };
    if (JSON.stringify(comment).includes(access)) throw transient();
    unique.set(row.id, comment);
  }
  return [...unique.values()].sort((a, b) =>
    b.created.localeCompare(a.created),
  );
}

function visibleThread(thread: CommentThread) {
  // Mask legacy cached messages too, even before the next import.
  return {
    synced: thread.synced,
    // Preserve coverage without exposing hidden authors or their comment text.
    ...(thread.comments.length >= 50 ? { atLimit: true } : {}),
    comments: thread.comments.filter(c => !c.own).map(c =>
      c.hidden || containsContact(c.text)
        ? { ...c, hidden: true, text: "[Possible phone, PNR or email hidden]" }
        : c),
  };
}

// Each personal review is private to the signed-in member. The connection row
// lock serializes marks, undo, hiding and sync. Keep only the last ten events.
const reviewEvent = (kind: "Checked" | "Undone" | "Changed") =>
  `jsonb_build_array(jsonb_build_object('action','${kind}','at',clock_timestamp()))`;

async function refreshAuthorReviews(
  c: PoolClient,
  page: string,
  post: string,
  prior: CommentThread | undefined,
  comments: FacebookComment[],
) {
  const keep: string[] = [];
  const changed: string[] = [];
  for (const comment of comments) {
    const old = prior?.comments.find((entry) => entry.id === comment.id);
    if (!old || old.own || comment.own || old.created !== comment.created) continue;
    keep.push(comment.id);
    // A masked or shortened body cannot establish that the text is unchanged.
    if (comment.hidden || comment.truncated || !comment.text ||
        old.text !== comment.text || old.authorUnknown !== comment.authorUnknown ||
        old.hidden !== comment.hidden || old.truncated !== comment.truncated)
      changed.push(comment.id);
  }
  await c.query(
    `DELETE FROM facebook_author_reviews
     WHERE page_id=$1 AND post_id=$2 AND NOT (comment_id=ANY($3::text[]))`,
    [page, post, keep],
  );
  if (changed.length)
    await c.query(
      `UPDATE facebook_author_reviews SET checked=false, version=version+1,
        history=${reviewEvent("Changed")} || (history - 9)
       WHERE page_id=$1 AND post_id=$2 AND comment_id=ANY($3::text[]) AND checked`,
      [page, post, changed],
    );
}

// Local inbox operations never need the Page credential.
export async function inboxSnapshot(
  c: PoolClient,
  me: Member,
  revision: string | null,
) {
  const { rows } = await c.query(
    `SELECT f.feed AS posts, f.comment_threads AS threads,
      COALESCE((SELECT jsonb_object_agg(r.post_id || ':' || r.comment_id,
        jsonb_build_object('checked',r.checked,'version',r.version,'history',r.history))
        FROM facebook_author_reviews r WHERE r.page_id=f.page_id AND r.member=m.id),
        '{}'::jsonb) AS reviews,
      f.profile_match IS NOT NULL AS linked, f.profile_version AS version,
      f.analytics->'tags' AS tags, f.inbox_seq AS sequence, m.facebook_seen AS seen
    FROM facebook_connection f CROSS JOIN members m
    WHERE f.slot=1 AND f.page_id IS NOT NULL AND f.revision::text=$1 AND m.id=$2`,
    [revision, me.id],
  );
  if (!rows.length)
    throw new PageError("Feed changed. Refresh the workspace.", 409);
  const { threads, linked, version, ...rest } = rows[0];
  const counts = { Page: 0, Profile: 0, Manual: 0 };
  const manual = [];
  const visible: Record<string, CommentThread> = {};
  for (const [post, thread] of Object.entries(threads as Record<string, CommentThread>)) {
    visible[post] = visibleThread(thread);
    for (const entry of thread.comments) {
      if (!entry.own) continue;
      counts[entry.own]++;
      if (entry.own === "Manual" && me.role === "Admin")
        manual.push({ postId: post, commentId: entry.id, synced: thread.synced,
          version: entry.assignmentVersion ?? 0, created: entry.created });
    }
  }
  return { ...rest, threads: visible, counts, manual, linked, version };
}

// The caller holds the connection row lock. Cache only the latest event on
// the comment. The append-only log also survives feed rotation and reconnects.
type Decision = NonNullable<FacebookComment["moderation"]>;
async function recordDecision(
  c: PoolClient, actor: number, page: string, post: string,
  target: FacebookComment, action: Decision["action"], reason: Decision["reason"],
) {
  const version = (target.moderation?.version ?? 0) + 1;
  const result = await c.query(
    `INSERT INTO facebook_moderation(page_id,post_id,comment_id,version,actor,action,reason)
     VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING happened`,
    [page, post, target.id, version, actor, action, reason],
  );
  if (!result.rowCount) throw new PageError("Decision changed. Refresh the inbox.", 409);
  target.moderation = {
    version, actor, action, reason, at: result.rows[0].happened.toISOString(),
  };
  await updateReplyPause(c, [[page, post, target.id].join(":")], blocked(target));
}

async function updateReplyPause(c: PoolClient, keys: string[], pause: boolean, ownTransition = false) {
  if (!keys.length) return;
  // A reserved/uncertain send must never turn back into a sendable draft.
  // Keep the writer's text and feedback. Invalidate any open editor or review.
  await c.query(
    `UPDATE items SET comment_blocked=$2, revision=revision+1, updated=clock_timestamp(),
       state=CASE WHEN ($2 OR $3) AND state IN ('Approved','In review')
         AND facebook_delivery IS DISTINCT FROM 'Unconfirmed' THEN 'Draft' ELSE state END
     WHERE facebook_comment=ANY($1::text[]) AND state <> 'Shared'
       AND (NOT $3 OR NOT $2 OR NOT comment_blocked)`,
    [keys, pause, ownTransition],
  );
}

async function refreshModeration(
  c: PoolClient, me: Member, page: string, post: string,
  prior: CommentThread | undefined, comments: FacebookComment[],
) {
  // A later author match can hide a comment that already had a draft or approval.
  // Invalidate those approvals once, without changing revisions on every sync.
  const ownKeys = comments.filter(x => x.own).map(x => [page, post, x.id].join(":"));
  await updateReplyPause(c, ownKeys, true, true);
  const returning = comments.filter(x => !prior?.comments.some(y => y.id === x.id));
  const history = new Map<string, Decision>();
  if (returning.length) {
    const result = await c.query(
      `SELECT DISTINCT ON (comment_id) comment_id, version, actor, action, reason, happened AS at
       FROM facebook_moderation WHERE page_id=$1 AND post_id=$2 AND comment_id=ANY($3::text[])
       ORDER BY comment_id, version DESC`,
      [page, post, returning.map(x => x.id)],
    );
    for (const { comment_id, ...entry } of result.rows) history.set(comment_id, entry as Decision);
  }
  for (const comment of comments) {
    const old = prior?.comments.find(x => x.id === comment.id);
    const decision = old?.moderation ?? history.get(comment.id);
    if (decision) comment.moderation = decision;
    if (comment.own) continue;
    // A missing baseline, masked body or shortened text cannot prove identity
    // of content. Never reuse a decision in that case.
    const changed = old ? old.text !== comment.text || old.created !== comment.created ||
      old.authorUnknown !== comment.authorUnknown || !!old.own ||
      old.hidden !== comment.hidden || old.truncated !== comment.truncated ||
      (!!decision && (comment.hidden || comment.truncated || !comment.text)) : !!decision;
    if (changed) {
      delete comment.replyCheck;
      if (decision?.action !== "Changed")
        await recordDecision(c, me.id, page, post, comment, "Changed", "edited");
    }
  }
}

const inboxBase = z.object({
  pageId: idSchema,
  revision: z.number().int().positive(),
});
const inboxCommand = z.discriminatedUnion("action", [
  inboxBase.extend({
    action: z.literal("facebookCampaignLink"),
    postId, commentId: postId, synced: z.string().max(40),
    version: z.number().int().nonnegative(),
    campaign: z.number().int().positive(), campaignRevision: z.number().int().positive(),
    linked: z.boolean(),
  }).strict(),
  inboxBase.extend({
    action: z.literal("facebookModerate"),
    postId, commentId: postId, synced: z.string().max(40),
    version: z.number().int().nonnegative(),
    decisionVersion: z.number().int().nonnegative(),
    decision: z.enum(["Ignore", "Restore", "Allow"]),
  }).strict(),
  inboxBase.extend({
    action: z.literal("facebookAuthorReview"),
    postId, commentId: postId, synced: z.string().max(40),
    version: z.number().int().nonnegative(),
    profileVersion: z.number().int().nonnegative(),
    reviewVersion: z.number().int().nonnegative(),
    checked: z.boolean(),
  }).strict(),
  inboxBase.extend({
    action: z.literal("facebookOwnComment"),
    postId, commentId: postId, synced: z.string().max(40),
    version: z.number().int().nonnegative(), hide: z.boolean(),
  }).strict(),
  inboxBase
    .extend({
      action: z.literal("facebookInboxSeen"),
      through: z.number().int().nonnegative(),
    })
    .strict(),
  inboxBase
    .extend({
      action: z.literal("facebookAssignComment"),
      postId,
      commentId: postId,
      synced: z.string().max(40),
      version: z.number().int().nonnegative(),
      assignee: z.number().int().positive().nullable(),
    })
    .strict(),
]);

export async function manageInbox(c: PoolClient, me: Member, input: unknown) {
  const cmd = inboxCommand.parse(input);
  if (cmd.action === "facebookInboxSeen") {
    const result = await c.query(
      `UPDATE members m SET facebook_seen=greatest(m.facebook_seen,$1)
      FROM facebook_connection f WHERE f.slot=1 AND f.page_id=$2 AND f.revision=$3 AND f.inbox_seq >= $1 AND m.id=$4`,
      [cmd.through, cmd.pageId, cmd.revision, me.id],
    );
    if (!result.rowCount)
      throw new PageError("Inbox changed. Refresh the workspace.", 409);
    return { seen: true };
  }
  if (cmd.action !== "facebookAuthorReview" && !["Admin", "Reviewer"].includes(me.role))
    throw new PageError("Only admins and reviewers can assign or moderate comments.", 403);
  if (cmd.action === "facebookOwnComment" && me.role !== "Admin")
    throw new PageError("Only admins can change hidden comments.", 403);
  const { postId: post } = cmd;
  // Use the same row lock as sync, reply checks, Page disconnect and direct sends.
  const connection = (await c.query(
    `SELECT comment_threads->$1::text AS thread, profile_version FROM facebook_connection
     WHERE slot=1 AND page_id=$2 AND revision=$3 AND feed @> $4::jsonb FOR UPDATE`,
    [post, cmd.pageId, cmd.revision, JSON.stringify([{ id: post }])],
  )).rows[0];
  const thread: CommentThread | undefined = connection?.thread;
  const target = thread?.comments.find((entry) => entry.id === cmd.commentId);
  if (
    !target ||
    !thread ||
    cmd.synced !== thread.synced ||
    (target.assignmentVersion ?? 0) !== cmd.version
  )
    throw new PageError(
      "The comment or assignment changed. Refresh the inbox.",
      409,
    );
  if (cmd.action === "facebookCampaignLink") {
    if (target.own || ignored(target)) throw new PageError("Comment is hidden.", 409);
    const updated = await c.query(
      "UPDATE campaigns SET revision=revision+1 WHERE id=$1 AND revision=$2 RETURNING name",
      [cmd.campaign, cmd.campaignRevision],
    );
    if (!updated.rowCount) throw new PageError("Campaign changed. Refresh the workspace.", 409);
    const changed = await c.query(cmd.linked
      ? "INSERT INTO campaign_comments(campaign,page_id,post_id,comment_id) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING"
      : "DELETE FROM campaign_comments WHERE campaign=$1 AND page_id=$2 AND post_id=$3 AND comment_id=$4",
      [cmd.campaign, cmd.pageId, post, cmd.commentId],
    );
    if (!changed.rowCount) throw new PageError("Link changed. Refresh the inbox.", 409);
    await c.query("INSERT INTO events(actor,action) VALUES($1,$2)", [me.id,
      (cmd.linked ? "linked a comment to " : "unlinked a comment from ") + updated.rows[0].name]);
    return { campaignSaved: true };
  }
  if (cmd.action === "facebookAuthorReview") {
    if (target.own || cmd.profileVersion !== connection.profile_version ||
        (cmd.checked && (target.hidden || target.truncated || !target.text.trim())))
      throw new PageError("Check the latest complete comment on Facebook first.", 409);
    const args = [cmd.pageId, post, target.id, me.id];
    const result = cmd.reviewVersion === 0 && cmd.checked
      ? await c.query(
          `INSERT INTO facebook_author_reviews
            (page_id,post_id,comment_id,member,version,checked,history)
           VALUES($1,$2,$3,$4,1,true,${reviewEvent("Checked")})
           ON CONFLICT DO NOTHING RETURNING version, checked, history`, args)
      : await c.query(
          `UPDATE facebook_author_reviews SET version=version+1, checked=$5,
             history=${reviewEvent(cmd.checked ? "Checked" : "Undone")} || (history - 9)
           WHERE page_id=$1 AND post_id=$2 AND comment_id=$3 AND member=$4
             AND version=$6 AND checked<>$5 RETURNING version, checked, history`,
          [...args, cmd.checked, cmd.reviewVersion]);
    if (!result.rowCount)
      throw new PageError("Your author check changed. Refresh before trying again.", 409);
    return { review: result.rows[0] };
  }
  let action = "cleared a Facebook comment assignment";
  if (cmd.action === "facebookModerate") {
    const reason = reviewReason(target, thread.comments);
    if (target.own || cmd.decisionVersion !== (target.moderation?.version ?? 0) ||
        ignored(target) !== (cmd.decision === "Restore") ||
        (cmd.decision === "Allow" && !reason))
      throw new PageError("Decision changed. Refresh the inbox.", 409);
    await recordDecision(c, me.id, cmd.pageId, post, target, cmd.decision,
      reason ?? reasonFor(target, thread.comments) ?? target.moderation?.reason ?? "manual");
    delete target.replyCheck;
    action = "updated local comment moderation · " + cmd.decision;
  } else if (cmd.action === "facebookOwnComment") {
    if (cmd.hide ? !!target.own : target.own !== "Manual")
      throw new PageError("Comment visibility changed. Refresh the inbox.", 409);
    await c.query(
      "DELETE FROM facebook_author_reviews WHERE page_id=$1 AND post_id=$2 AND comment_id=$3",
      [cmd.pageId, post, target.id],
    );
    if (cmd.hide) target.own = "Manual";
    else delete target.own;
    delete target.replyCheck;
    await updateReplyPause(c, [[cmd.pageId, post, target.id].join(":")], cmd.hide || blocked(target), true);
    action = cmd.hide ? "hid an own comment in the team inbox" : "restored a hidden comment";
  } else {
    if (target.own || ignored(target)) throw new PageError("Comment is hidden.", 409);
    const { assignee } = cmd;
    if (assignee !== null) {
      const { rows } = await c.query(
        "SELECT name FROM members WHERE id=$1 AND active AND role<>'Viewer' FOR SHARE",
        [assignee],
      );
      if (!rows.length)
        throw new PageError("Choose an active teammate with write access.", 409);
      action = "assigned a Facebook comment to " + rows[0].name;
    }
    target.assignee = assignee;
  }
  target.assignmentVersion = cmd.version + 1;
  await c.query(
    "UPDATE facebook_connection SET comment_threads=jsonb_set(comment_threads,ARRAY[$1::text],$2::jsonb) WHERE slot=1",
    [post, JSON.stringify(thread)],
  );
  await c.query("INSERT INTO events(actor,action) VALUES($1,$2)", [
    me.id,
    action,
  ]);
  if (cmd.action === "facebookModerate") return { moderation: target.moderation };
  return cmd.action === "facebookOwnComment" ? { hidden: cmd.hide } : { assigned: true };
}

export async function savedComments(
  c: PoolClient,
  post: string,
  revision: string | null,
) {
  const { rows } = await c.query(
    "SELECT comment_threads -> $1::text AS thread FROM facebook_connection WHERE slot=1 AND page_id IS NOT NULL AND revision::text=$2 AND feed @> $3::jsonb",
    [postId.parse(post), revision, JSON.stringify([{ id: post }])],
  );
  if (!rows.length)
    throw new PageError(
      "Post or connection changed. Refresh the workspace.",
      409,
    );
  return { thread: rows[0].thread ? visibleThread(rows[0].thread) : null };
}

export async function checkComment(
  c: PoolClient,
  key: string,
  incoming: string,
) {
  const [page, post, comment] = key.split(":");
  const { rows } = await c.query(
    "SELECT comment_threads -> $1::text AS thread FROM facebook_connection WHERE slot=1 AND page_id=$2 FOR SHARE",
    [post, page],
  );
  const thread: CommentThread | undefined = rows[0]?.thread;
  const original = thread?.comments.find((row) => row.id === comment);
  if (!original?.text || original.own || blocked(original) || original.hidden ||
      containsContact(original.text) || original.text !== incoming)
    throw new PageError(
      "Comment changed or unavailable. Refresh and check the original before replying.",
      409,
    );
}

export async function facebookStatus(c: PoolClient) {
  const { rows } = await c.query(
    "SELECT page_id,name,status,post_grant,insights_grant,verified,checked,revision,synced,sync_notice FROM facebook_connection WHERE slot=1",
  );
  const status = { ...rows[0], ready: hasKey(), scheduler:process.env.ANRVS_LOCAL_SCHEDULER==="1" };
  // ANRVS-012 also saved this informational message on successful syncs.
  if (
    status.sync_notice ===
    "Some engagement counts are unavailable from Facebook."
  )
    status.sync_notice = null;
  return status;
}
export async function facebookAction(
  c: PoolClient,
  me: Member,
  input: Record<string, unknown>,
  read: ReadGraph = readGraph,
) {
  if (me.role !== "Admin")
    throw new PageError("Only admins manage connections.", 403);
  const deadline =
    Date.now() + (input.action === "facebookAnalytics" ? 25000 : 12000);
  const action = z
    .enum([
      "facebookLinkProfile",
      "facebookUnlinkProfile",
      "facebookFind",
      "facebookFindById",
      "facebookConnectById",
      "facebookConnect",
      "facebookCheck",
      "facebookSync",
      "facebookAnalytics",
      "facebookClassify",
      "facebookComments",
      "facebookCheckReply",
      "facebookReadReplies",
      "facebookCheckBatch",
      "facebookDisconnect",
    ])
    .parse(input.action);
  if (action === "facebookFindById") {
    key();
    const id = idSchema.parse(input.pageId);
    const { name } = await directPage(
      id,
      credential.parse(input.token),
      read,
      deadline,
    );
    return { pages: [{ id, name }] };
  }
  if (action === "facebookFind") {
    key();
    const { result } = await pages(
      credential.parse(input.token),
      read,
      deadline,
    );
    return { pages: result };
  }
  const row = (
    await c.query("SELECT * FROM facebook_connection WHERE slot=1 FOR UPDATE")
  ).rows[0];
  if (!row || row.revision !== input.revision)
    throw new PageError(
      "Connection changed. Refresh before trying again.",
      409,
    );
  const id = idSchema.parse(input.pageId);
  if (row.page_id && row.page_id !== id)
    throw new PageError(
      "Disconnect the current Page before changing Pages.",
      409,
    );
  const event = async (label: string) => {
    await c.query("INSERT INTO events(actor,action) VALUES($1,$2)", [
      me.id,
      label,
    ]);
  };
  if (action === "facebookLinkProfile" || action === "facebookUnlinkProfile") {
    const link = action === "facebookLinkProfile";
    if (row.page_id !== id || input.version !== row.profile_version ||
        !!row.profile_match === link)
      throw new PageError("Profile setting changed. Refresh the inbox.", 409);
    let match: string | null = null;
    if (link) {
      const token = credential.parse(input.token);
      // Confirm the token manages this exact Page, without replacing Page access.
      await directPage(id, token, read, deadline);
      const who = z.object({ id: idSchema }).safeParse(await read("me", "id", token, deadline));
      if (!who.success || who.data.id === id)
        throw new PageError("Use a user token for a manager of this Page.", 403);
      match = profileKey(id, who.data.id);
    }
    await c.query(
      "UPDATE facebook_connection SET profile_match=$1, profile_version=profile_version+1 WHERE slot=1",
      [match],
    );
    await c.query("DELETE FROM facebook_author_reviews WHERE page_id=$1", [id]);
    await event(link ? "enabled personal comment filtering" : "disabled personal comment filtering");
    return { linked: link };
  }
  if (action === "facebookConnect" || action === "facebookConnectById") {
    key();
    const token = credential.parse(input.token);
    let name: string;
    let access: string;
    if (action === "facebookConnectById") {
      // Repeat the lookup at confirmation. Never reuse a preview credential.
      ({ name, access } = await directPage(id, token, read, deadline));
    } else {
      const listed = await pages(token, read, deadline, id);
      if (!listed.access) throw transient();
      access = listed.access;
      name = await verify(id, access, read, deadline);
    }
    // Keep only the grant signal. Failure cannot disable read-only setup or replies.
    let postGrant: boolean | null = null;
    let insightsGrant: boolean | null = null;
    try {
      const result = await read(
        "me/permissions",
        "permission,status",
        token,
        deadline,
      );
      const grants = z
        .object({
          data: z.array(
            z.object({ permission: z.string(), status: z.string() }),
          ),
        })
        .parse(result);
      insightsGrant = grants.data.some(
        (g) => g.permission === "read_insights" && g.status === "granted",
      );
      postGrant = grants.data.some(
        (g) => g.permission === "pages_manage_posts" && g.status === "granted",
      );
    } catch {
      postGrant = null;
    }
    await c.query(
      "UPDATE facebook_connection SET page_id=$1,name=$2,secret=$3,post_grant=$4,insights_grant=$5,sync_notice=NULL,status='Verified',verified=clock_timestamp(),checked=clock_timestamp(),revision=revision+1 WHERE slot=1",
      [id, name, sealPageToken(id, access), postGrant, insightsGrant],
    );
    await event(
      (row.page_id ? "reconnected" : "connected") + " Facebook Page · " + name,
    );
    return { message: "Facebook Page verified and connected." };
  }
  if (!row.page_id) throw new PageError("No Facebook Page connected.", 409);
  if (action === "facebookDisconnect") {
    await c.query(
      "UPDATE facebook_connection SET page_id=NULL,name=NULL,secret=NULL,profile_match=NULL,profile_version=profile_version+1,post_grant=NULL,insights_grant=NULL,analytics=NULL,feed='[]'::jsonb,comment_threads='{}'::jsonb,synced=NULL,sync_notice=NULL,status='Disconnected',verified=NULL,checked=NULL,revision=revision+1 WHERE slot=1",
    );
    await c.query("DELETE FROM facebook_author_reviews WHERE page_id=$1", [id]);
    await event("disconnected Facebook Page · " + row.name);
    return {
      message:
        "Local connection removed. Manage remaining permissions in Facebook.",
    };
  }
  if (action === "facebookClassify") {
    // A local correction uses the same connection lock and revision as a refresh.
    const report: AnalyticsSnapshot | null = row.analytics;
    const target = postId.parse(input.post);
    if (
      !report?.posts.some((p) => p.id === target) ||
      (target.includes("_") && !target.startsWith(id + "_"))
    )
      throw new PageError(
        "This post is outside the current report. Refresh analytics.",
        409,
      );
    const label = z
      .object({
        stations: z.array(z.string().min(1).max(80)).max(50),
        project: z.string().min(1).max(80).nullable(),
      })
      .strict()
      .nullable()
      .parse(input.label);
    const tags = { ...report.tags };
    if (label) {
      const stations = label.stations;
      if (new Set(stations).size !== stations.length)
        throw new PageError("Select each station once.", 400);
      if (stations.length) {
        const found = await c.query(
          "SELECT station FROM stations WHERE station=ANY($1::text[]) FOR KEY SHARE",
          [stations],
        );
        if (found.rows.length !== stations.length)
          throw new PageError(
            "Station list changed. Refresh the workspace.",
            409,
          );
      }
      if (label.project) {
        const project = await c.query(
          "SELECT topic FROM station_log WHERE topic=$1 AND kind='Project' AND revision=(SELECT max(revision) FROM station_log WHERE topic=$1) AND (to_jsonb(station_log)->'tracker'->>'operation') IS DISTINCT FROM 'Archive'",
          [label.project],
        );
        if (!project.rows.length)
          throw new PageError("Choose a railway project from Stations.", 409);
      }
      tags[target] = label;
    } else delete tags[target];
    await c.query(
      "UPDATE facebook_connection SET analytics=$1::jsonb, revision=revision+1 WHERE slot=1",
      [JSON.stringify({ ...report, tags })],
    );
    await event(
      (label ? "updated" : "reset") + " Facebook analytics labels · " + target,
    );
    return {
      message: label
        ? "Post labels saved for the team."
        : "Automatic station matching restored.",
    };
  }
  const post = [
    "facebookComments",
    "facebookCheckReply",
    "facebookReadReplies",
    "facebookCheckBatch",
  ].includes(action)
    ? postId.parse(input.postId)
    : null;
  if (post && !row.feed?.some((item: FacebookPost) => item.id === post))
    throw new PageError("Select a post from the current Facebook feed.", 409);
  const snapshot: CommentThread | undefined = post
    ? row.comment_threads?.[post]
    : undefined;
  const target =
    action === "facebookCheckReply" || action === "facebookReadReplies"
      ? postId.parse(input.commentId)
      : null;
  const current = target
    ? snapshot?.comments.find((c) => c.id === target)
    : undefined;
  if (target && (!current || current.own || ignored(current) || snapshot?.synced !== input.synced))
    throw new PageError(
      "Comments changed. Refresh the workspace and try again.",
      409,
    );
  const batch =
    action === "facebookCheckBatch"
      ? z.array(postId).min(1).max(4).parse(input.commentIds)
      : null;
  if (
    batch &&
    (!snapshot ||
      snapshot.synced !== input.synced ||
      new Set(batch).size !== batch.length ||
      batch.some((key) => !snapshot.comments.some((entry) => entry.id === key && !entry.own && !ignored(entry))))
  )
    throw new PageError("Comments changed. Refresh before checking.", 409);
  let name: string;
  let access: string;
  try {
    access = unseal(id, row.secret);
    name = await verify(id, access, read, deadline);
  } catch (e) {
    if (!(e instanceof PageError)) throw e;
    const status = e.denied ? "Reconnect" : "Check failed";
    await c.query(
      "UPDATE facebook_connection SET status=$1,checked=clock_timestamp(),revision=revision+1 WHERE slot=1",
      [status],
    );
    if (row.status !== status)
      await event("could not verify Facebook Page · " + row.name);
    return { connectionError: e.message };
  }
  if (post) {
    // The connection lock also serializes feed replacement and disconnect.
    // Updating one thread leaves the feed revision and other open threads valid.
    if (action === "facebookReadReplies" && target) {
      const replies = replyList.safeParse(
        await read(target + "/comments", previewFields, access, deadline),
      );
      if (!replies.success) throw transient();
      // Only display explicitly public replies by this Page. Never cache the text.
      const messages = replies.data.data
        .filter((r) => r.from?.id === id && r.is_private === false)
        .map((r) => {
          const body = r.message?.trim() || "[No text available]";
          if (body.includes(access) || containsContact(body))
            return "[Possible private details hidden]";
          return body.length > 3000 ? body.slice(0, 2999) + "…" : body;
        });
      return { messages };
    }
    let thread: CommentThread;
    let checked = 0, matched = 0, incomplete = 0;
    if (batch && snapshot) {
      const results = await Promise.allSettled(
        batch.map((key) => probeReplies(id, key, access, read, deadline)),
      );
      const denied = results.find(
        (r) => r.status === "rejected" && (r.reason?.denied || [403, 429].includes(r.reason?.status)),
      );
      if (denied?.status === "rejected") throw denied.reason;
      thread = {
        synced: snapshot.synced,
        comments: snapshot.comments.map((entry) => {
          const result = results[batch.indexOf(entry.id)];
          if (result?.status !== "fulfilled") return entry;
          checked++;
          if (result.value.found) matched++;
          else if (!result.value.complete) incomplete++;
          return { ...entry, replyCheck: result.value };
        }),
      };
    } else if (target && current && snapshot) {
      const replyCheck = await probeReplies(id, target, access, read, deadline);
      thread = {
        synced: snapshot.synced,
        comments: snapshot.comments.map((c) =>
          c.id === target ? { ...c, replyCheck } : c,
        ),
      };
    } else {
      const comments = await readComments(id, row.profile_match, post, access, read, deadline);
      // Keep dated checks only for the same unchanged comment.
      for (const comment of comments) {
        const prior = snapshot?.comments.find((c) => c.id === comment.id);
        // A temporarily missing actor must not undo a known match or manual hide.
        if (!comment.own && prior?.own === "Manual") comment.own = "Manual";
        if (!comment.own && comment.authorUnknown &&
            (prior?.own === "Page" || (prior?.own === "Profile" && row.profile_match))) {
          comment.own = prior.own;
          comment.text = "";
        }
        // Pre-upgrade comments start as read. Edits preserve ownership and arrival.
        comment.arrival = prior ? (prior.arrival ?? 0) : (row.inbox_seq ?? 0) + 1;
        if (prior?.assignmentVersion) {
          comment.assignmentVersion = prior.assignmentVersion;
          comment.assignee = prior.assignee;
        }
        if (prior?.replyCheck && prior.text === comment.text)
          comment.replyCheck = prior.replyCheck;
      }
      await refreshModeration(c, me, id, post, snapshot, comments);
      await refreshAuthorReviews(c, id, post, snapshot, comments);
      thread = { synced: new Date().toISOString(), comments };
    }
    await c.query(
      "UPDATE facebook_connection SET comment_threads=jsonb_set(comment_threads,ARRAY[$1::text],$2::jsonb),name=$3,status='Verified',checked=clock_timestamp(),verified=clock_timestamp(),inbox_seq=inbox_seq+$4 WHERE slot=1",
      [post, JSON.stringify(thread), name, action === "facebookComments" ? 1 : 0],
    );
    if (batch) {
      await event(
        "checked Facebook replies · " + checked + " of " + batch.length,
      );
      return { checked, matched, incomplete };
    }
    if (target) {
      await event("checked for a Facebook Page reply");
      return { replyChecked: true };
    }
    await event("synced Facebook comments · " + visibleThread(thread).comments.length);
    return { commentsSynced: true };
  }
  if (action === "facebookAnalytics") {
    let report: AnalyticsSnapshot;
    try {
      report = await collectAnalytics(
        id,
        access,
        row.insights_grant === true,
        read,
        deadline,
        row.analytics,
      );
    } catch (e) {
      if (!(e instanceof PageError)) throw e;
      if (e.denied && e.status === 400) {
        await c.query(
          "UPDATE facebook_connection SET status=$1,checked=clock_timestamp(),revision=revision+1 WHERE slot=1",
          ["Reconnect"],
        );
      }
      return {
        connectionError:
          "Analytics refresh failed. Saved data unchanged. " + e.message,
      };
    }
    await c.query(
      "UPDATE facebook_connection SET analytics=$1::jsonb,name=$2,status='Verified',checked=clock_timestamp(),verified=clock_timestamp(),revision=revision+1 WHERE slot=1",
      [JSON.stringify(report), name],
    );
    await event(
      "refreshed Facebook analytics · " + report.posts.length + " posts",
    );
    return {
      message:
        "Analytics refreshed. " +
        report.posts.length +
        " recent posts checked.",
    };
  }
  if (action === "facebookSync") {
    let posts: FacebookPost[];
    try {
      posts = await publishedPosts(id, access, read, deadline);
    } catch (e) {
      if (!(e instanceof PageError)) throw e;
      const expired = e.denied && e.status === 400;
      const notice = expired
        ? "Facebook rejected the token during the last sync."
        : e.status === 403
          ? "Meta denied post access. Check pages_read_engagement and the selected Page."
          : "Sync failed. Check your connection and retry.";
      await c.query(
        "UPDATE facebook_connection SET sync_notice=$1,status=$2,checked=clock_timestamp(),verified=clock_timestamp(),revision=revision+1 WHERE slot=1",
        [notice, expired ? "Reconnect" : "Verified"],
      );
      if (row.sync_notice !== notice)
        await event("could not sync Facebook posts");
      return { syncFailed: true };
    }
    const retained = Object.fromEntries(
      posts
        .filter((post) => row.comment_threads?.[post.id])
        .map((post) => [post.id, row.comment_threads[post.id]]),
    );
    await c.query(
      "UPDATE facebook_connection SET feed=$1::jsonb,comment_threads=$4::jsonb,synced=clock_timestamp(),sync_notice=$2,name=$3,status='Verified',checked=clock_timestamp(),verified=clock_timestamp(),revision=revision+1 WHERE slot=1",
      [JSON.stringify(posts), null, name, JSON.stringify(retained)],
    );
    await c.query(
      "DELETE FROM facebook_author_reviews WHERE page_id=$1 AND NOT (post_id=ANY($2::text[]))",
      [id, Object.keys(retained)],
    );
    await event("synced Facebook posts · " + posts.length);
    return {
      message:
        "Facebook feed updated. Received " +
        posts.length +
        (posts.length === 1 ? " post." : " posts."),
    };
  }
  await c.query(
    "UPDATE facebook_connection SET name=$1,status='Verified',verified=clock_timestamp(),checked=clock_timestamp(),revision=revision+1 WHERE slot=1",
    [name],
  );
  await event("verified Facebook Page · " + name);
  return { message: "Facebook Page identity verified." };
}

// Only explicit delivery actions use this transport. Never follow redirects.
type Receipt = { id: string } | { rejected: true } | null;

async function graphWrite(
  url: string,
  body: FormData | URLSearchParams,
  access: string,
  send: typeof fetch,
  timeout: number,
) {
  if (process.env.META_APP_SECRET)
    body.set(
      "appsecret_proof",
      createHmac("sha256", process.env.META_APP_SECRET)
        .update(access)
        .digest("hex"),
    );
  const response = await send(url, {
    method: "POST",
    headers: { Authorization: "Bearer " + access },
    body,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(timeout),
  });
  const data = await response.json();
  return { response, data };
}

export async function postPageReply(
  comment: string,
  text: string,
  access: string,
  send: typeof fetch = fetch,
): Promise<Receipt> {
  const url =
    "https://graph.facebook.com/v27.0/" + postId.parse(comment) + "/comments";
  const body = new URLSearchParams({ message: text });
  const { response, data } = await graphWrite(url, body, access, send, 12000);
  if (
    response.ok &&
    !data?.error &&
    postId.safeParse(data?.id).success &&
    data.id !== comment &&
    !data.id.includes(access)
  )
    return { id: data.id };
  // Only an explicit validation/permission rejection is eligible for a new attempt.
  if (explicitRejection(response, data)) return { rejected: true };
  return null;
}

const sendRequest = z
  .object({
    action: z.literal("facebookSendReply"),
    id: z.number().int().positive(),
    revision: z.number().int().positive(),
    pageId: idSchema,
    pageRevision: z.number().int().positive(),
    confirmed: z.literal(true),
  })
  .strict();

const liveComment = z.object({
  from: actorField,
  id: postId,
  message: z.string(),
  can_comment: z.literal(true),
  is_private: z.literal(false),
});

// Enter inside db()'s transaction. Commit a durable guard BEFORE contacting
// the write endpoint, then re-lock and re-authorize in the next transaction.
// A rollback after dispatch must never enable replay.
export async function sendFacebookReply(
  c: PoolClient,
  me: Member,
  input: unknown,
  reauthorize: () => Promise<Member>,
  read: ReadGraph = readGraph,
  post: (
    comment: string,
    text: string,
    access: string,
  ) => Promise<Receipt> = postPageReply,
) {
  if (me.role !== "Admin")
    throw new PageError("Only local admins can publish replies.", 403);
  const parsed = sendRequest.safeParse(input);
  if (!parsed.success)
    throw new PageError("Confirm one approved reply and its Page.");
  const { id, revision, pageId, pageRevision } = parsed.data;
  const lock = async (reserved: boolean) => {
    const fb = (
      await c.query("SELECT * FROM facebook_connection WHERE slot=1 FOR UPDATE")
    ).rows[0];
    const item = (
      await c.query("SELECT * FROM items WHERE id=$1 FOR UPDATE", [id])
    ).rows[0];
    if (
      fb?.page_id !== pageId ||
      fb.status !== "Verified" ||
      fb.revision !== pageRevision
    )
      throw new PageError(
        "Refresh and verify the connected Page before sending.",
        409,
      );
    if (
      !item ||
      item.state !== "Approved" ||
      item.kind !== "Reply" ||
      item.platform !== "Facebook" ||
      !item.facebook_comment ||
      item.permalink ||
      item.revision !== revision + Number(reserved) ||
      item.facebook_reply_id ||
      (reserved
        ? item.facebook_delivery !== "Unconfirmed"
        : item.facebook_delivery != null &&
          item.facebook_delivery !== "Rejected")
    )
      throw new PageError(
        "Refresh this reply. Only an unsent, approved Facebook comment reply can be sent.",
        409,
      );
    const [page, postKey, target] = item.facebook_comment.split(":");
    const thread: CommentThread | undefined = fb.comment_threads?.[postKey];
    const original = thread?.comments.find((row) => row.id === target);
    if (
      page !== pageId ||
      !postId.safeParse(target).success ||
      !fb.feed.some((p: FacebookPost) => p.id === postKey) ||
      !original?.text ||
      original.own || blocked(original) || item.comment_blocked || containsContact(original.text) ||
      original.text !== item.incoming ||
      original.hidden ||
      original.truncated
    )
      throw new PageError(
        "Sync comments. The original must be current, complete and visible.",
        409,
      );
    if (original.replyCheck?.found)
      throw new PageError(
        "Page already replied. Check Facebook before any manual follow-up.",
        409,
      );
    if (!item.body?.trim() || containsContact(item.body))
      throw new PageError(
        "Check the approved text for private contact details before sharing.",
        409,
      );
    return {
      item,
      target,
      postKey,
      thread: thread!,
      profile: fb.profile_match,
      access: unseal(pageId, fb.secret),
    };
  };
  const first = await lock(false);
  const deadline = Date.now() + 12000;
  await verify(pageId, first.access, read, deadline);
  const original = liveComment.safeParse(
    await read(
      first.target,
      "id,message,can_comment,is_private,from{id}",
      first.access,
      deadline,
    ),
  );
  if (
    !original.success ||
    original.data.id !== first.target ||
    selfMatch(pageId, first.profile, original.data.from?.id) ||
    original.data.message.trim() !== first.item.incoming
  )
    throw new PageError(
      "Facebook comment changed or replies are unavailable. Check the original.",
      409,
    );
  if (
    (
      await probeReplies(
        pageId,
        first.target,
        first.access,
        read,
        deadline,
        true,
      )
    ).found
  )
    throw new PageError(
      "Page already replied. Recheck Page reply in the inbox before following up.",
      409,
    );

  const log = async (label: string) => {
    await c.query("INSERT INTO events(actor,item,action) VALUES($1,$2,$3)", [
      me.id,
      id,
      label,
    ]);
  };
  await c.query(
    "UPDATE items SET facebook_delivery='Unconfirmed',revision=revision+1,updated=clock_timestamp() WHERE id=$1",
    [id],
  );
  await log("requested a public Facebook reply");
  await c.query("COMMIT");
  await c.query("BEGIN");
  const actor = await reauthorize();
  if (actor.id !== me.id || actor.role !== "Admin")
    throw new PageError("Sign in again.", 403);
  const { item, target, postKey, thread, access, profile } = await lock(true);
  if (
    item.body !== first.item.body ||
    item.incoming !== first.item.incoming ||
    item.facebook_comment !== first.item.facebook_comment ||
    profile !== first.profile ||
    access !== first.access ||
    thread.synced !== first.thread.synced ||
    Date.now() > deadline
  )
    throw new PageError(
      "Context changed during confirmation. Verify on Facebook before manual sharing.",
      409,
    );
  let receipt: Receipt;
  try {
    receipt = await post(target, item.body, access);
  } catch {
    receipt = null;
  }
  if (!receipt) {
    await log("could not confirm Facebook delivery");
    return {
      id,
      connectionError:
        "Delivery unconfirmed. Check Facebook before sharing manually. Resending is blocked.",
    };
  }
  if ("rejected" in receipt) {
    await c.query(
      "UPDATE items SET facebook_delivery='Rejected',revision=revision+1,updated=clock_timestamp() WHERE id=$1",
      [id],
    );
    await log("Facebook rejected a reply");
    return {
      id,
      connectionError:
        "Meta rejected the reply. Check pages_manage_engagement, Page access and text, then reconnect if needed.",
    };
  }
  const [, postPart] = postKey.split("_");
  const link =
    "https://www.facebook.com/" +
    pageId +
    "/posts/" +
    (postPart || postKey) +
    "?comment_id=" +
    target.split("_").pop() +
    "&reply_comment_id=" +
    receipt.id.split("_").pop();
  await c.query(
    "UPDATE items SET state='Shared',facebook_delivery='Sent',facebook_reply_id=$2,permalink=$3,revision=revision+1,updated=clock_timestamp() WHERE id=$1",
    [id, receipt.id, link],
  );
  const entry = thread.comments.find((row) => row.id === target)!;
  entry.replyCheck = { found: true, checked: new Date().toISOString() };
  await c.query(
    "UPDATE facebook_connection SET comment_threads=jsonb_set(comment_threads,ARRAY[$1::text],$2::jsonb) WHERE slot=1",
    [postKey, JSON.stringify(thread)],
  );
  await log("published a reply on Facebook");
  return { id, message: "Facebook confirmed the public reply. Link saved." };
}

// ANRVS-015. Treat uncertain writes as potentially successful, even after a crash.
function explicitRejection(
  response: Response,
  data: {
    id?: unknown;
    post_id?: unknown;
    error?: { code?: number; is_transient?: boolean };
  } | null,
) {
  return (
    [400, 401, 403].includes(response.status) &&
    data?.id == null &&
    data?.post_id == null &&
    [10, 100, 102, 190, 200, 283].includes(data?.error?.code ?? -1) &&
    !data?.error?.is_transient
  );
}

const postRequest = sendRequest.extend({
  action: z.literal("facebookPublishPost"),
  images: z.array(z.number().int().positive()).max(4),
});
type Photo = {
  id: number;
  format: string;
  image_hash: string;
  image: Buffer;
  bytes: number;
};

// No library URLs, private filenames, metadata or caller-provided bytes go to Meta.
async function stagePhoto(
  photo: Photo,
  pageId: string,
  access: string,
  send: typeof fetch,
  deadline: number,
) {
  if (
    !Buffer.isBuffer(photo.image) ||
    !photo.bytes ||
    photo.image.length !== photo.bytes ||
    photo.bytes > 10 * 1024 * 1024 ||
    createHash("sha256").update(photo.image).digest("hex") !==
      photo.image_hash ||
    !["jpeg", "png", "webp"].includes(photo.format)
  )
    throw new PageError("Check the saved image before publishing.", 409);
  let bytes = photo.image,
    format = photo.format;
  if (format === "webp") {
    const sharp = (await import("sharp")).default;
    bytes = await sharp(bytes, { limitInputPixels: 32000000 }).png().toBuffer();
    format = "png";
  }
  if (bytes.length > 10000000)
    throw new PageError(
      "Photo exceeds 10 MB after conversion. Use a smaller image.",
      409,
    );
  const body = new FormData();
  body.set("published", "false");
  body.set(
    "source",
    new Blob([new Uint8Array(bytes)], { type: "image/" + format }),
    "photo." + format,
  );
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw transient();
  const { response, data } = await graphWrite(
    "https://graph.facebook.com/v27.0/" + pageId + "/photos",
    body,
    access,
    send,
    Math.min(20000, remaining),
  );
  if (data?.post_id != null) return null;
  if (
    !response.ok ||
    data?.error ||
    !idSchema.safeParse(data?.id).success ||
    data.id === pageId ||
    data.id.includes(access)
  )
    throw new PageError(
      "Photo upload failed. Check the images and pages_manage_posts. No feed post was sent.",
      409,
    );
  return data.id as string;
}

// ANRVS-019. Only the local launcher dispatches jobs. There is no HTTP tick endpoint.
const scheduleRequest = postRequest.extend({
  action: z.literal("facebookSchedulePost"),
  at: z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/),
});
const cancelRequest = sendRequest
  .pick({ id: true, revision: true, confirmed: true })
  .extend({ action: z.literal("facebookCancelSchedule") });
type Job = {
  id: number;
  item: number;
  revision: number;
  actor: number;
  page_id: string;
  due: Date;
  images: number[];
  signature: string;
};
type Mode = { at: string } | { job: Job };

export function scheduleInstant(at: string, now = Date.now()) {
  const due = Date.parse(at + ":00+05:30");
  if (
    !Number.isFinite(due) ||
    new Date(due + 330 * 60000).toISOString().slice(0, 16) !== at ||
    due - now < 60000 ||
    due - now > 90 * 86400000
  )
    throw new PageError(
      "Choose a valid IST time at least one minute and at most 90 days ahead.",
    );
  return new Date(due);
}

export async function manageSchedule(
  c: PoolClient,
  me: Member,
  input: unknown,
) {
  if (me.role !== "Admin")
    throw new PageError("Only admins can manage Facebook schedules.", 403);
  const cancel = cancelRequest.safeParse(input);
  if (cancel.success) {
    const { id, revision } = cancel.data;
    const item = await c.query(
      "SELECT 1 FROM items WHERE id=$1 AND revision=$2 FOR UPDATE",
      [id, revision],
    );
    if (
      !item.rowCount ||
      !(
        await c.query(
          "UPDATE facebook_schedules SET status='Cancelled',updated=clock_timestamp() WHERE item=$1 AND status='Scheduled' RETURNING id",
          [id],
        )
      ).rowCount
    )
      throw new PageError(
        "Schedule already changed or processing. Refresh and check Facebook.",
        409,
      );
    await c.query(
      "UPDATE items SET revision=revision+1,updated=clock_timestamp() WHERE id=$1",
      [id],
    );
    await c.query(
      "INSERT INTO events(actor,item,action) VALUES($1,$2,'cancelled Facebook scheduling and kept the calendar reminder')",
      [me.id, id],
    );
    return { id, message: "Schedule cancelled. Calendar reminder kept." };
  }
  const data = scheduleRequest.safeParse(input);
  if (!data.success)
    throw new PageError("Review the post, date and Page, then confirm.");
  if (process.env.ANRVS_LOCAL_SCHEDULER !== "1")
    throw new PageError("Start the local scheduler using START.cmd.", 409);
  const { at, ...post } = data.data;
  return publishFacebookPost(
    c,
    me,
    { ...post, action: "facebookPublishPost" },
    async () => me,
    readGraph,
    fetch,
    { at },
  );
}

async function saveSchedule(
  c: PoolClient,
  me: Member,
  post: z.infer<typeof postRequest>,
  due: Date,
  signature: string,
) {
  const { id, revision, pageId, images } = post;
  const campaign = (
    await c.query("SELECT campaign FROM post_plans WHERE item=$1 FOR UPDATE", [
      id,
    ])
  ).rows[0]?.campaign;
  if (
    campaign &&
    !(
      await c.query(
        "SELECT 1 FROM campaigns WHERE id=$1 AND ($2::timestamptz AT TIME ZONE 'Asia/Kolkata')::date BETWEEN starts AND ends FOR SHARE",
        [campaign, due],
      )
    ).rowCount
  )
    throw new PageError("Choose a time inside the campaign dates.", 409);
  await c.query(
    `INSERT INTO post_plans(item,due,assignee) VALUES($1,$2,$3)
    ON CONFLICT(item) DO UPDATE SET due=excluded.due`,
    [id, due, me.id],
  );
  const old = await c.query(
    "UPDATE facebook_schedules SET status='Cancelled',note='Replaced by a new schedule',updated=clock_timestamp() WHERE item=$1 AND status='Scheduled'",
    [id],
  );
  await c.query(
    `INSERT INTO facebook_schedules(item,actor,page_id,revision,due,signature,images,status)
     VALUES($1,$2,$3,$4,$5,$6,$7,'Scheduled')`,
    [id, me.id, pageId, revision + 1, due, signature, images],
  );
  await c.query(
    "UPDATE items SET revision=revision+1,facebook_delivery=NULL,updated=clock_timestamp() WHERE id=$1",
    [id],
  );
  const when =
    new Date(due.getTime() + 330 * 60000)
      .toISOString()
      .slice(0, 16)
      .replace("T", " ") + " IST";
  await c.query("INSERT INTO events(actor,item,action) VALUES($1,$2,$3)", [
    me.id,
    id,
    (old.rowCount ? "rescheduled" : "scheduled") +
      " public Facebook post for " +
      when +
      " · Page " +
      pageId,
  ]);
  return {
    id,
    message:
      "Scheduled for " + when + ". Keep the PC awake and START.cmd running.",
  };
}

async function jobStatus(c: PoolClient, job: Job, status: string, note = "") {
  const changed = await c.query(
    `UPDATE facebook_schedules SET status=$2,note=$3,updated=clock_timestamp()
    WHERE id=$1 AND status=$4`,
    [
      job.id,
      status,
      note,
      status === "Unconfirmed" ? "Scheduled" : "Unconfirmed",
    ],
  );
  if (!changed.rowCount) throw new PageError("Schedule changed.", 409);
}

// Owns both transactions. A committed Unconfirmed guard is never made retryable on an exception.
export async function dispatchNext(
  c: PoolClient,
  read: ReadGraph = readGraph,
  send: typeof fetch = fetch,
) {
  const job: Job | undefined = (
    await c.query(
      "SELECT * FROM facebook_schedules WHERE status='Scheduled' AND due<=clock_timestamp() ORDER BY due,id LIMIT 1",
    )
  ).rows[0];
  if (!job) return false;
  const authorize = async () => {
    const member = (
      await c.query(
        "SELECT id,name,role FROM members WHERE id=$1 AND active AND role='Admin' FOR NO KEY UPDATE",
        [job.actor],
      )
    ).rows[0];
    if (!member)
      throw new PageError("The scheduling admin no longer has access.", 403);
    return member;
  };
  try {
    await c.query("BEGIN");
    const me = await authorize();
    const page = (
      await c.query(
        "SELECT revision FROM facebook_connection WHERE slot=1 FOR UPDATE",
      )
    ).rows[0];
    await c.query("SELECT id FROM items WHERE id=$1 FOR UPDATE", [job.item]);
    if (
      !(
        await c.query(
          "SELECT 1 FROM facebook_schedules WHERE id=$1 AND status='Scheduled' AND due<=clock_timestamp() FOR UPDATE",
          [job.id],
        )
      ).rowCount
    ) {
      await c.query("ROLLBACK");
      return false;
    }
    await publishFacebookPost(
      c,
      me,
      {
        action: "facebookPublishPost",
        confirmed: true,
        pageId: job.page_id,
        pageRevision: page.revision,
        id: job.item,
        revision: job.revision,
        images: job.images,
      },
      authorize,
      read,
      send,
      { job },
    );
    await c.query("COMMIT");
    return true;
  } catch (error) {
    await c.query("ROLLBACK");
    // Match the original schedule ID. Never cancel a concurrent replacement.
    const note =
      error instanceof PageError &&
      error.message === "Missed the five-minute publishing window."
        ? error.message
        : "Preflight failed. Check admin access, Page connection, approval, photos and duplicates.";
    await c.query(
      `WITH failed AS (
       UPDATE facebook_schedules SET status='Failed',note=$2,updated=clock_timestamp()
       WHERE id=$1 AND status='Scheduled' RETURNING actor,item)
       INSERT INTO events(actor,item,action) SELECT actor,item,'Facebook schedule failed · ' || $2 FROM failed`,
      [job.id, note],
    );
    return true;
  }
}
export async function publishFacebookPost(
  c: PoolClient,
  me: Member,
  input: unknown,
  reauthorize: () => Promise<Member>,
  read: ReadGraph = readGraph,
  send: typeof fetch = fetch,
  mode?: Mode,
) {
  if (me.role !== "Admin")
    throw new PageError("Only local admins can publish Facebook posts.", 403);
  const parsed = postRequest.safeParse(input);
  if (!parsed.success)
    throw new PageError("Confirm one approved post, its photos and Page.");
  const { id, revision, pageId, pageRevision, images } = parsed.data;
  const job = mode && "job" in mode ? mode.job : undefined;
  const log = async (action: string) => {
    await c.query("INSERT INTO events(actor,item,action) VALUES($1,$2,$3)", [
      me.id,
      id,
      action,
    ]);
  };
  // Serialize all direct publications for this single-Page workspace.
  const lock = async (reserved: boolean) => {
    const fb = (
      await c.query(
        "SELECT page_id,name,secret,status,revision,post_grant FROM facebook_connection WHERE slot=1 FOR UPDATE",
      )
    ).rows[0];
    if (
      fb?.page_id !== pageId ||
      fb.status !== "Verified" ||
      fb.revision !== pageRevision ||
      fb.post_grant !== true
    )
      throw new PageError(
        "Refresh or reconnect the same Page with pages_manage_posts.",
        409,
      );
    const item = (
      await c.query("SELECT * FROM items WHERE id=$1 FOR UPDATE", [id])
    ).rows[0];
    if (
      !item ||
      item.revision !== revision + Number(reserved) ||
      item.kind !== "Post" ||
      item.platform !== "Facebook" ||
      item.state !== "Approved" ||
      item.facebook_comment ||
      item.facebook_reply_id ||
      item.facebook_post_id ||
      item.permalink ||
      (reserved
        ? item.facebook_delivery !== "Unconfirmed"
        : item.facebook_delivery != null &&
          item.facebook_delivery !== "Rejected")
    )
      throw new PageError(
        "Refresh the post. Only an unsent, approved Facebook post can be published.",
        409,
      );
    if (
      !item.body?.trim() ||
      containsContact(item.body) ||
      (item.category === "Official update" && !item.source)
    )
      throw new PageError(
        "Check the approved caption for contact details or a missing official source.",
        409,
      );
    const media = (
      await c.query(
        "SELECT m.id,m.image_hash FROM item_media a JOIN media m ON m.id=a.media_id WHERE a.item=$1 ORDER BY a.position FOR SHARE OF a,m",
        [id],
      )
    ).rows;
    if (
      media.length !== images.length ||
      media.some((m, i) => m.id !== images[i])
    )
      throw new PageError(
        "Attachments changed. Refresh and preview again.",
        409,
      );
    const duplicate = await c.query(
      `SELECT 1 FROM items i WHERE i.id<>$1 AND i.kind='Post' AND i.platform='Facebook'
       AND (i.state='Shared' OR i.facebook_delivery='Unconfirmed' OR EXISTS
       (SELECT 1 FROM facebook_schedules s WHERE s.item=i.id AND s.status='Scheduled')) AND i.body=$2
       AND ARRAY(SELECT media_id FROM item_media WHERE item=i.id ORDER BY position)=$3::int[]
       UNION ALL SELECT 1 FROM facebook_schedules WHERE item=$1 AND status='Scheduled' AND $4::boolean LIMIT 1`,
      [id, item.body, images, !mode],
    );
    if (duplicate.rowCount)
      throw new PageError(
        "An identical Facebook post is scheduled, shared or unconfirmed. Check the Page before sharing.",
        409,
      );
    const due =
      job?.due ?? (mode && "at" in mode ? scheduleInstant(mode.at) : null);
    // Bind consent to the exact approved payload and connection, not the analytics revision.
    const signature = due
      ? createHmac("sha256", key())
          .update(fb.secret)
          .update(
            JSON.stringify([
              pageId,
              fb.name,
              me.id,
              id,
              job ? revision : revision + 1,
              due.toISOString(),
              item.body,
              media.map((m) => [m.id, m.image_hash]),
            ]),
          )
          .digest("hex")
      : "";
    if (job) {
      if (
        job.signature !== signature ||
        !(
          await c.query(
            "SELECT 1 FROM post_plans WHERE item=$1 AND due=$2 FOR SHARE",
            [id, job.due],
          )
        ).rowCount
      )
        throw new PageError("Scheduled content or connection changed.", 409);
      if (
        Date.now() < job.due.getTime() ||
        Date.now() - job.due.getTime() > 300000
      )
        throw new PageError("Missed the five-minute publishing window.", 409);
    }
    return {
      due,
      signature,
      body: item.body as string,
      name: fb.name as string,
      hashes: media.map((m) => m.image_hash),
      access: unseal(pageId, fb.secret),
    };
  };
  const first = await lock(false);
  if (mode && "at" in mode && first.due)
    return saveSchedule(c, me, parsed.data, first.due, first.signature);
  const { access, body } = first;
  const name = await verify(pageId, access, read, Date.now() + 12000);
  if (first.name !== name)
    throw new PageError(
      "The Page name changed. Check access and preview again.",
      409,
    );
  const deadline = Date.now() + 60000;
  const uploaded: string[] = [];
  let unexpectedPublication = false;
  for (const image of images) {
    const photo = (
      await c.query(
        "SELECT id,format,image_hash,image,bytes FROM media WHERE id=$1",
        [image],
      )
    ).rows[0];
    try {
      const staged = await stagePhoto(photo, pageId, access, send, deadline);
      if (staged === null) {
        unexpectedPublication = true;
        break;
      }
      if (uploaded.includes(staged))
        throw new PageError(
          "Duplicate photo response. No feed post was sent.",
          409,
        );
      uploaded.push(staged);
    } catch (e) {
      if (e instanceof PageError) throw e;
      throw new PageError(
        "Could not prepare all photos. No feed post was sent. Check your connection and images.",
        502,
      );
    }
  }
  if (job) {
    if (Date.now() - job.due.getTime() > 300000 && !unexpectedPublication)
      throw new PageError("Missed the five-minute publishing window.", 409);
    await jobStatus(c, job, "Unconfirmed");
  }
  // Staging is unpublished. Commit the guard before the only public feed write.
  await c.query(
    "UPDATE items SET facebook_delivery='Unconfirmed',revision=revision+1,updated=clock_timestamp() WHERE id=$1",
    [id],
  );
  await log(
    "requested a public Facebook post · Page " +
      pageId +
      " · photos " +
      images.length,
  );
  await c.query("COMMIT");
  await c.query("BEGIN");
  const actor = await reauthorize();
  if (actor.id !== me.id || actor.role !== "Admin")
    throw new PageError("Sign in again.", 403);
  const current = await lock(true);
  if (
    current.access !== access ||
    current.body !== body ||
    current.name !== name ||
    current.hashes.some((hash, i) => hash !== first.hashes[i]) ||
    Date.now() > deadline
  )
    throw new PageError(
      "Confirmation changed or expired. Check Facebook before manual sharing.",
      409,
    );
  const uncertain = async () => {
    await log("could not confirm Facebook post delivery");
    return {
      id,
      connectionError:
        "Delivery unconfirmed. Do not post again. Check the Page and record the link if published.",
    };
  };
  if (unexpectedPublication) return uncertain();
  const payload = new URLSearchParams({ message: body });
  uploaded.forEach((media_fbid, i) =>
    payload.set("attached_media[" + i + "]", JSON.stringify({ media_fbid })),
  );
  let result;
  try {
    result = await graphWrite(
      "https://graph.facebook.com/v27.0/" + pageId + "/feed",
      payload,
      access,
      send,
      20000,
    );
  } catch {
    return uncertain();
  }
  const { response, data } = result;
  if (explicitRejection(response, data)) {
    await c.query(
      "UPDATE items SET facebook_delivery='Rejected',revision=revision+1,updated=clock_timestamp() WHERE id=$1",
      [id],
    );
    if (job)
      await jobStatus(
        c,
        job,
        "Failed",
        "Facebook rejected the post. Check permissions and content.",
      );
    await log("Facebook rejected a post");
    return {
      id,
      connectionError:
        "Meta rejected the post. Check Page access, pages_manage_posts and the approved content before retrying.",
    };
  }
  const receipt = postId.safeParse(data?.id);
  if (
    !response.ok ||
    data?.error ||
    !receipt.success ||
    receipt.data === pageId ||
    receipt.data.includes(access) ||
    (receipt.data.includes("_") && !receipt.data.startsWith(pageId + "_"))
  )
    return uncertain();
  const link =
    "https://www.facebook.com/" +
    pageId +
    "/posts/" +
    receipt.data.split("_").pop();
  await c.query(
    "UPDATE items SET state='Shared',facebook_delivery='Sent',facebook_post_id=$2,permalink=$3,revision=revision+1,updated=clock_timestamp() WHERE id=$1",
    [id, receipt.data, link],
  );
  if (job) await jobStatus(c, job, "Published");
  await log("published a Facebook post · " + receipt.data);
  return {
    id,
    message: "Facebook confirmed the post. Open the saved link to review it.",
  };
}

// ANRVS-016. Only retain validated counts, public post details and timestamps.
// A Page period is one Meta window. Unique viewers cannot be added across days.
const insightCount = z.number().int().nonnegative().safe();
const seriesSchema = z.object({
  name: z.string(),
  period: z.string(),
  values: z
    .array(z.object({ value: z.unknown(), end_time: z.string().optional() }))
    .max(100),
});
function series(raw: unknown, name: string, period: string) {
  const envelope = z
    .object({ data: z.array(z.unknown()).max(25) })
    .safeParse(raw);
  if (!envelope.success) return [];
  const entries = envelope.data.data.flatMap((entry) => {
    const row = seriesSchema.safeParse(entry);
    return row.success && row.data.name === name && row.data.period === period
      ? [row.data]
      : [];
  });
  return entries.length === 1 ? entries[0].values : [];
}

async function collectAnalytics(
  id: string,
  token: string,
  grant: boolean,
  read: ReadGraph,
  deadline: number,
  previous?: AnalyticsSnapshot | null,
): Promise<AnalyticsSnapshot> {
  const posts: FacebookPost[] = [];
  const seenIds = new Set<string>();
  const cursors: (string | undefined)[] = [];
  let more = false;
  let after: string | undefined;
  for (let i = 0; i < 4; i++) {
    const batch: { after?: string; more?: boolean; next?: string } = { after };
    const rows = await publishedPosts(id, token, read, deadline, batch);
    cursors.push(after);
    for (const row of rows)
      if (!seenIds.has(row.id)) {
        seenIds.add(row.id);
        posts.push(row);
      }
    more = !!batch.more;
    if (!batch.next || cursors.includes(batch.next)) break;
    after = batch.next;
  }
  posts.sort((a, b) => b.published.localeCompare(a.published));
  // Separate optional reads keep a missing metric from suppressing the others.
  async function optional(
    path: string,
    fields: string,
    period?: InsightPeriod,
    cursor?: string,
  ) {
    try {
      return await read(path, fields, token, deadline, cursor, period);
    } catch (e) {
      if (e instanceof PageError && (e.status === 403 || e.status === 502))
        return null;
      throw e;
    }
  }
  async function pageMetric(
    metric: string,
    period: InsightPeriod,
  ): Promise<PageValue | null> {
    if (!grant) return null;
    const raw = await optional(id + "/insights", metric, period);
    const values = series(raw, metric, period);
    let latest: PageValue | null = null;
    for (const { value, end_time } of values) {
      const n = insightCount.safeParse(value);
      if (
        !n.success ||
        !end_time ||
        !/^\d{4}-\d\d-\d\dT/.test(end_time) ||
        !Number.isFinite(Date.parse(end_time))
      )
        continue;
      const end = new Date(end_time).toISOString();
      if (!latest || end > latest.end) latest = { value: n.data, end };
    }
    return latest;
  }
  const known = new Set(posts.map((p) => p.id));
  async function postMetric(metric: string) {
    const map = new Map<string, number>();
    if (!grant || !posts.length) return map;
    const seen = new Set<string>();
    const disputed = new Set<string>();
    for (const cursor of cursors) {
      const raw = await optional(
        id + "/published_posts",
        "id,insights.metric(" +
          metric +
          ").period(lifetime){name,period,values}",
        undefined,
        cursor,
      );
      const rows = z
        .object({ data: z.array(z.unknown()).max(25) })
        .safeParse(raw);
      if (!rows.success) continue;

      for (const entry of rows.data.data) {
        const row = z
          .object({ id: postId, insights: z.unknown() })
          .safeParse(entry);
        if (!row.success || !known.has(row.data.id)) continue;
        const key = row.data.id;
        if (disputed.has(key)) continue;
        if (seen.has(key)) {
          disputed.add(key);
          map.delete(key);
          continue;
        }
        seen.add(key);
        const values = series(row.data.insights, metric, "lifetime");
        if (values.length !== 1) continue;
        const n = insightCount.safeParse(values[0].value);
        if (n.success) map.set(key, n.data);
      }
    }
    return map;
  }
  const [
    profile,
    weekViews,
    weekUnique,
    monthViews,
    monthUnique,
    views,
    unique,
  ] = await Promise.all([
    optional("me", "id,followers_count"),
    pageMetric("page_media_view", "week"),
    pageMetric("page_total_media_view_unique", "week"),
    pageMetric("page_media_view", "days_28"),
    pageMetric("page_total_media_view_unique", "days_28"),
    postMetric("post_media_view"),
    postMetric("post_total_media_view_unique"),
  ]);
  const follower = z
    .object({ id: z.literal(id), followers_count: insightCount })
    .safeParse(profile);
  const asOf = new Date().toISOString();
  const followers = follower.success ? follower.data.followers_count : null;
  const history = new Map<string, number>();
  const ist = (iso: string) =>
    new Date(Date.parse(iso) + 19800000).toISOString().slice(0, 10);
  const firstDay = ist(
    new Date(Date.parse(asOf) - 89 * 86400000).toISOString(),
  );
  for (const entry of previous?.history ?? [])
    if (entry.day >= firstDay) history.set(entry.day, entry.followers);
  if (previous?.followers != null && ist(previous.asOf) >= firstDay)
    history.set(ist(previous.asOf), previous.followers);
  if (followers != null) history.set(ist(asOf), followers);
  return {
    asOf,
    followers,
    more,
    tags: previous?.tags ?? {},
    history: Array.from(history, ([day, followers]) => ({
      day,
      followers,
    })).sort((a, b) => a.day.localeCompare(b.day)),
    week: { views: weekViews, unique: weekUnique },
    days_28: { views: monthViews, unique: monthUnique },
    posts: posts.map((p) => ({
      id: p.id,
      published: p.published,
      text: Array.from(p.text).slice(0, 5000).join(""),
      link: p.link,
      reactions: p.reactions,
      comments: p.comments,
      shares: p.shares,
      views: views.get(p.id) ?? null,
      unique: unique.get(p.id) ?? null,
    })),
  };
}
