import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from "node:crypto";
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
): Promise<unknown> {
  const feed = /^\d{1,32}\/published_posts$/.test(path);
  const comments = /^\d{1,32}(?:_\d{1,32})?\/comments$/.test(path);
  if (!feed && !comments && path !== "me" && path !== "me/accounts")
    idSchema.parse(path);
  const url = new URL("https://graph.facebook.com/v27.0/" + path);
  url.searchParams.set("fields", fields);
  if (path === "me/accounts") url.searchParams.set("limit", "100");
  if (feed) url.searchParams.set("limit", "25");
  if (comments) {
    url.searchParams.set("limit", "50");
    if (fields !== replyFields) {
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
) {
  const path = id + "/published_posts";
  const load = (fields: string) => read(path, fields, token, deadline);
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
const replyList = z.object({
  data: z
    .array(
      z.object({
        from: z.object({ id: idSchema.nullish() }).nullish(),
        is_private: z.boolean().nullish(),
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
) {
  try {
    const result = replyList.safeParse(
      await read(comment + "/comments", replyFields, access, deadline),
    );
    if (!result.success) throw transient();
    return {
      checked: new Date().toISOString(),
      found: result.data.data.some(
        (r) => r.from?.id === id && r.is_private !== true,
      ),
    };
  } catch (e) {
    if (e instanceof PageError && e.denied && e.status === 400) throw e;
    throw new PageError(
      "Could not verify this reply. Open View comment and check Facebook. Any previous result is unchanged.",
      e instanceof PageError && e.status === 403 ? 403 : 502,
    );
  }
}

const commentList = z.object({
  data: z
    .array(
      z.object({
        id: postId,
        message: z.string().max(100000).nullish(),
        created_time: z.union([z.string(), z.number()]),
      }),
    )
    .max(50),
});

// Never request authors, attachments, reactions or replies. Ignore all paging URLs.
async function readComments(
  post: string,
  access: string,
  read: ReadGraph,
  deadline: number,
) {
  let body: unknown;
  try {
    body = await read(
      post + "/comments",
      "id,message,created_time",
      access,
      deadline,
    );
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
    const hidden =
      /(?:[0-9०-९][\s.()-]*){10}|[\w.+-]{1,128}@[\w.-]+\.\w+|\bpnr\b|पीएनआर/iu.test(
        text,
      );
    const truncated = !hidden && text.length > 3000;
    const comment = {
      id: row.id,
      created: created.toISOString(),
      hidden,
      truncated,
      text: hidden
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
  return { thread: rows[0].thread as CommentThread | null };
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
  if (!original?.text || original.text !== incoming)
    throw new PageError(
      "Comment changed or unavailable. Refresh and check the original before replying.",
      409,
    );
}

export async function facebookStatus(c: PoolClient) {
  const { rows } = await c.query(
    "SELECT page_id,name,status,verified,checked,revision,synced,sync_notice FROM facebook_connection WHERE slot=1",
  );
  const status = { ...rows[0], ready: hasKey() };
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
  const deadline = Date.now() + 12000;
  const action = z
    .enum([
      "facebookFind",
      "facebookFindById",
      "facebookConnectById",
      "facebookConnect",
      "facebookCheck",
      "facebookSync",
      "facebookComments",
      "facebookCheckReply",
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
    await c.query(
      "UPDATE facebook_connection SET page_id=$1,name=$2,secret=$3,sync_notice=NULL,status='Verified',verified=clock_timestamp(),checked=clock_timestamp(),revision=revision+1 WHERE slot=1",
      [id, name, sealPageToken(id, access)],
    );
    await event(
      (row.page_id ? "reconnected" : "connected") + " Facebook Page · " + name,
    );
    return { message: "Facebook Page verified and connected." };
  }
  if (!row.page_id) throw new PageError("No Facebook Page connected.", 409);
  if (action === "facebookDisconnect") {
    await c.query(
      "UPDATE facebook_connection SET page_id=NULL,name=NULL,secret=NULL,feed='[]'::jsonb,comment_threads='{}'::jsonb,synced=NULL,sync_notice=NULL,status='Disconnected',verified=NULL,checked=NULL,revision=revision+1 WHERE slot=1",
    );
    await event("disconnected Facebook Page · " + row.name);
    return {
      message:
        "Local connection removed. Manage remaining permissions in Facebook.",
    };
  }
  const post =
    action === "facebookComments" || action === "facebookCheckReply"
      ? postId.parse(input.postId)
      : null;
  if (post && !row.feed?.some((item: FacebookPost) => item.id === post))
    throw new PageError("Select a post from the current Facebook feed.", 409);
  const snapshot: CommentThread | undefined = post
    ? row.comment_threads?.[post]
    : undefined;
  const target =
    action === "facebookCheckReply" ? postId.parse(input.commentId) : null;
  const current = target
    ? snapshot?.comments.find((c) => c.id === target)
    : undefined;
  if (target && (!current || snapshot?.synced !== input.synced))
    throw new PageError(
      "Comments changed. Refresh the workspace and try again.",
      409,
    );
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
    let thread: CommentThread;
    if (target && current && snapshot) {
      const replyCheck = await probeReplies(id, target, access, read, deadline);
      thread = {
        synced: snapshot.synced,
        comments: snapshot.comments.map((c) =>
          c.id === target ? { ...c, replyCheck } : c,
        ),
      };
    } else {
      const comments = await readComments(post, access, read, deadline);
      // Keep dated checks only for the same unchanged comment.
      for (const comment of comments) {
        const prior = snapshot?.comments.find(
          (c) => c.id === comment.id && c.text === comment.text,
        );
        if (prior?.replyCheck) comment.replyCheck = prior.replyCheck;
      }
      thread = { synced: new Date().toISOString(), comments };
    }
    await c.query(
      "UPDATE facebook_connection SET comment_threads=jsonb_set(comment_threads,ARRAY[$1::text],$2::jsonb),name=$3,status='Verified',checked=clock_timestamp(),verified=clock_timestamp() WHERE slot=1",
      [post, JSON.stringify(thread), name],
    );
    if (target) {
      await event("checked for a Facebook Page reply");
      return { replyChecked: true };
    }
    await event("synced Facebook comments · " + thread.comments.length);
    return { commentsSynced: true };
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
