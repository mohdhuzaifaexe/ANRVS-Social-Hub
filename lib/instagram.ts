// Instagram API with Facebook Login. This module exposes reads only.
// Credentials and provider paging URLs never enter view models.
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";
import { get } from "node:https";
import { z } from "zod";
import { privateReply } from "./moderation.mjs";

export class InstagramError extends Error {
  status: number;
  constructor(message: string, status = 409) {
    super(message);
    this.status = status;
  }
}
const changed = () =>
  new InstagramError("Account or access changed. Reload and preview the account again.");
const denied = () =>
  new InstagramError(
    "Instagram access expired or was denied. Check permissions and reconnect.",
    403,
  );
const invalid = () =>
  new InstagramError("Instagram returned incomplete data. Your last snapshot is unchanged.", 502);
const timeout = () => new InstagramError("Instagram timed out. Try later.", 504);
const id = z.string().regex(/^\d{1,32}$/);
const accountSchema = z.object({
  id,
  page: id,
  username: z.string().regex(/^[a-zA-Z0-9._]{1,30}$/),
});
type Account = z.infer<typeof accountSchema>;
type Comment = { id: string; text: string; date: string };
type Media = {
  id: string;
  type: string;
  caption: string;
  date: string;
  link: string | null;
  thumb: string | null;
  likes?: number | null;
  reported?: number | null;
  partial?: boolean;
  comments: Comment[] | null;
  checked: string | null;
};
export type IGSnapshot = {
  account: Account;
  expires: number;
  allowed: boolean;
  media: Media[];
  synced: string | null;
  limited: boolean;
  windowSize?: number;
  moreMedia?: boolean;
  mediaPartial?: boolean;
};
export type IGRow = { revision: number; snapshot: IGSnapshot | null; secret: Buffer | null };
export type IGChoice = Account & {
  proof: string;
  until: number;
  allowed: boolean;
  expires: number;
};
export type IGView = {
  mode: "sample" | "live" | "off";
  revision: number;
  snapshot: IGSnapshot | null;
  choices?: IGChoice[];
  notice?: string;
};
export type Reader = (
  path: string,
  fields: string,
  token: string,
  deadline: number,
  after?: string,
) => Promise<unknown>;
export type IGSource = {
  key: Buffer;
  token?: string;
  app: string;
  read: Reader;
  thumbnail?: (url: string, deadline: number) => Promise<string | null>;
};
const end = (deadline: number) => {
  if (Date.now() >= deadline) throw timeout();
};
export function graphError(status: number, code?: number) {
  if (status === 429 || [4, 17, 32, 613].includes(code ?? 0))
    return new InstagramError("Instagram rate limit reached. Wait before trying again.", 429);
  if ([401, 403].includes(status) || [10, 190, 200].includes(code ?? 0)) return denied();
  return invalid();
}

// No redirects, automatic retries, Graph batch writes or provider error logging.
async function bytes(url: URL, deadline: number, max: number, bearer?: string) {
  end(deadline);
  return new Promise<{ status: number; body: Buffer }>((resolve, reject) => {
    const req = get(
      url,
      { headers: bearer ? { Authorization: "Bearer " + bearer } : {} },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (data: Buffer) => {
          size += data.length;
          if (size > max) req.destroy(invalid());
          else chunks.push(data);
        });
        res.on("error", () => reject(invalid()));
        res.on("end", () => {
          if (!res.complete || size > max) reject(invalid());
          else resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks) });
        });
      },
    );
    const timer = setTimeout(() => req.destroy(timeout()), Math.max(1, deadline - Date.now()));
    req.on("close", () => clearTimeout(timer));
    req.on("error", (err) => reject(err instanceof InstagramError ? err : invalid()));
  });
}
export function graphReader(appToken: string): Reader {
  return async (path, fields, token, deadline, after) => {
    if (!/^(debug_token|me\/accounts|\d{1,32}\/(media|comments))$/.test(path)) throw invalid();
    const url = new URL("https://graph.facebook.com/v25.0/" + path);
    const debug = path === "debug_token";
    if (debug) url.searchParams.set("input_token", token);
    else {
      url.searchParams.set("fields", fields);
      url.searchParams.set("limit", "12");
      if (after) url.searchParams.set("after", after);
    }
    const { body, status } = await bytes(url, deadline, 1024 * 1024, debug ? appToken : token);
    let json;
    try {
      json = JSON.parse(body.toString("utf8"));
    } catch {
      throw graphError(status);
    }
    if (status !== 200 || json?.error) throw graphError(status, json?.error?.code);
    return json;
  };
}
export async function thumbnail(raw: string, deadline: number) {
  // Never forward a token or signed URL to a browser. Allow only Meta image hosts.
  try {
    const url = new URL(raw);
    if (
      url.protocol !== "https:" ||
      url.port ||
      url.username ||
      url.password ||
      !/\.(cdninstagram\.com|fbcdn\.net)$/.test(url.hostname)
    )
      return null;
    const { body, status } = await bytes(
      url,
      Math.min(deadline, Date.now() + 2500),
      5 * 1024 * 1024,
    );
    if (
      status !== 200 ||
      !(
        body.subarray(0, 2).equals(Buffer.from([255, 216])) ||
        body.subarray(0, 4).equals(Buffer.from([137, 80, 78, 71]))
      )
    )
      return null;
    const { default: sharp } = await import("sharp");
    const image = await sharp(body, { limitInputPixels: 20000000 })
      .resize(320, 320, { fit: "inside" })
      .jpeg({ quality: 76 })
      .toBuffer();
    return "data:image/jpeg;base64," + image.toString("base64");
  } catch {
    return null;
  }
}
const pageSchema = z.object({
  data: z.array(z.unknown()).max(50),
  paging: z
    .object({
      next: z.string().optional(),
      cursors: z.object({ after: z.string().max(2048).optional() }).optional(),
    })
    .optional(),
});
async function pages(
  read: Reader,
  path: string,
  fields: string,
  token: string,
  deadline: number,
  maxPages = 2,
) {
  const rows: unknown[] = [];
  let after: string | undefined;
  const seen = new Set<string>();
  for (let n = 0; n < maxPages; n++) {
    end(deadline);
    const page = pageSchema.safeParse(await read(path, fields, token, deadline, after));
    if (!page.success) throw invalid();
    rows.push(...page.data.data);
    if (!page.data.paging?.next) return { rows, limited: false };
    after = page.data.paging.cursors?.after;
    if (!after || seen.has(after)) return { rows, limited: true, stalled: true };
    seen.add(after);
  }
  return { rows, limited: true };
}
const grant = z.object({
  app_id: id,
  type: z.literal("USER"),
  is_valid: z.literal(true),
  user_id: id,
  expires_at: z.number().int().positive(),
  data_access_expires_at: z.number().int().nonnegative().optional(),
  scopes: z.array(z.string()),
});
async function discover(source: IGSource, token: string, deadline: number, commentPage?: string) {
  const info = z
    .object({ data: grant })
    .safeParse(await source.read("debug_token", "", token, deadline));
  if (!info.success || info.data.data.app_id !== source.app) throw denied();
  const g = info.data.data;
  const expires = 1000 * Math.min(g.expires_at, g.data_access_expires_at || g.expires_at);
  if (
    expires <= Date.now() ||
    expires > 8.64e15 ||
    !["pages_show_list", "instagram_basic", "pages_read_engagement"].every((x) =>
      g.scopes.includes(x),
    )
  )
    throw denied();
  const allowed = g.scopes.includes("instagram_manage_comments");
  const fields =
    "id,instagram_business_account{id,username}" + (commentPage && allowed ? ",access_token" : "");
  const { rows, limited } = await pages(source.read, "me/accounts", fields, token, deadline);
  let pageToken: string | undefined;
  const accounts = new Map<string, Account>();
  for (const row of rows) {
    const item = z
      .object({
        id,
        access_token: z.string().optional(),
        instagram_business_account: z.object({ id, username: z.string() }).nullish(),
      })
      .safeParse(row);
    if (!item.success) throw invalid();
    const ig = item.data.instagram_business_account;
    if (!ig) continue;
    const a = accountSchema.safeParse({ ...ig, page: item.data.id });
    if (!a.success || ig.username.includes(token)) throw invalid();
    const old = accounts.get(ig.id);
    if (old && (old.page !== a.data.page || old.username !== a.data.username)) throw changed();
    if (
      commentPage === a.data.page &&
      item.data.access_token &&
      /^[!-~]{10,16384}$/.test(item.data.access_token)
    )
      pageToken = item.data.access_token;
    accounts.set(ig.id, a.data);
  }
  if (!accounts.size)
    throw new InstagramError(
      "No linked professional account found in the first two pages. Use manual sharing.",
    );
  return {
    accounts: [...accounts.values()],
    expires,
    allowed,
    limited,
    user: g.user_id,
    pageToken,
  };
}
function proof(
  source: IGSource,
  actor: number,
  revision: number,
  a: Account,
  access: Awaited<ReturnType<typeof discover>>,
  until: number,
) {
  return createHmac("sha256", source.key)
    .update(
      JSON.stringify([
        "ig-choice",
        actor,
        revision,
        a,
        access.user,
        access.allowed,
        access.expires,
        until,
        source.token,
      ]),
    )
    .digest("hex");
}
function seal(key: Buffer, a: Account, token: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from("instagram:" + a.page + ":" + a.id));
  const data = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]);
}
function unlock(key: Buffer, a: Account, secret: Buffer) {
  try {
    const d = createDecipheriv("aes-256-gcm", key, secret.subarray(0, 12));
    d.setAAD(Buffer.from("instagram:" + a.page + ":" + a.id));
    d.setAuthTag(secret.subarray(12, 28));
    return Buffer.concat([d.update(secret.subarray(28)), d.final()]).toString("utf8");
  } catch {
    throw changed();
  }
}
function clean(text: string, token: string) {
  if (
    text.includes(token) ||
    privateReply(text) ||
    /(?:access_token=|https?:\/\/|@[\w.]+)/i.test(text)
  )
    return "[Private details or link hidden]";
  return Array.from(text.trim()).slice(0, 500).join("");
}
const date = z.string().refine((x) => Number.isFinite(Date.parse(x)));
const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).nullable().catch(null);
const asset = z.object({
  like_count: count,
  comments_count: count,
  id,
  owner: z.object({ id }),
  media_type: z.string(),
  caption: z.string().optional(),
  timestamp: date,
  permalink: z.string().optional(),
  media_url: z.string().optional(),
  thumbnail_url: z.string().optional(),
});
const comment = z.object({
  id,
  media: z.object({ id }),
  text: z.string(),
  timestamp: date,
  hidden: z.boolean().optional(),
});
const base = { revision: z.number().int().positive() };
const target = { ...base, accountId: id };
const actions = z.discriminatedUnion("action", [
  z.object({ ...base, action: z.literal("instagramFind") }).strict(),
  z
    .object({
      ...target,
      action: z.literal("instagramConnect"),
      confirm: z.literal(true),
      proof: z.string().length(64),
      until: z.number().int(),
    })
    .strict(),
  z.object({ ...target, action: z.literal("instagramPreviewRenewal") }).strict(),
  z.object({
    ...target,
    action: z.literal("instagramRenew"),
    proof: z.string().length(64),
    until: z.number().int(),
    confirm: z.literal(true),
  }).strict(),
  z.object({ ...target, action: z.literal("instagramSync") }).strict(),
  z.object({ ...target, action: z.literal("instagramOlder") }).strict(),
  z
    .object({
      ...target,
      action: z.literal("instagramBatch"),
      mediaIds: z
        .array(id)
        .min(1)
        .max(4)
        .refine((ids) => new Set(ids).size === ids.length),
    })
    .strict(),
  z.object({ ...target, action: z.literal("instagramComments"), mediaId: id }).strict(),
  z
    .object({ ...target, action: z.literal("instagramDisconnect"), confirm: z.literal(true) })
    .strict(),
]);

export async function instagramStep(
  row: IGRow,
  actor: number,
  raw: unknown,
  source: IGSource | null,
): Promise<{ next?: IGRow; choices?: IGChoice[]; notice?: string }> {
  const parsed = actions.safeParse(raw);
  if (!parsed.success)
    throw new InstagramError("Invalid Instagram action or missing confirmation.", 400);
  const input = parsed.data,
    saved = row.snapshot;
  if (input.revision !== row.revision) throw changed();
  const revision = row.revision + 1,
    deadline = Date.now() + 15000;
  if (input.action === "instagramDisconnect") {
    if (!saved || input.accountId !== saved.account.id) throw changed();
    return { next: { revision, snapshot: null, secret: null } };
  }
  if (!source) throw new InstagramError("Instagram reads are disabled. Use manual sharing.", 403);
  if (input.action === "instagramFind" || input.action === "instagramConnect") {
    if (saved) throw changed();
    const token = source.token;
    if (!token) throw new InstagramError("Server access unavailable. Keep sharing manually.", 403);
    if (input.action === "instagramConnect" && input.until <= Date.now()) throw changed();
    const access = await discover(source, token, deadline);
    end(deadline);
    const { expires, allowed } = access;
    if (expires <= Date.now()) throw denied();
    if (input.action === "instagramFind") {
      const until = Math.min(expires, Date.now() + 300000);
      return {
        choices: access.accounts.map((a) => ({
          ...a,
          allowed,
          expires,
          until,
          proof: proof(source, actor, row.revision, a, access, until),
        })),
        notice: access.limited ? "Showing only the first two pages of accounts." : undefined,
      };
    }
    const account = access.accounts.find((a) => a.id === input.accountId);
    if (
      !account ||
      input.until <= Date.now() ||
      proof(source, actor, row.revision, account, access, input.until) !== input.proof
    )
      throw changed();
    return {
      next: {
        revision,
        secret: seal(source.key, account, token),
        snapshot: { account, allowed, expires, media: [], synced: null, limited: false },
      },
    };
  }
  if (!saved || !row.secret || input.accountId !== saved.account.id) throw changed();
  // Check the replacement independently of the old expiry. No sync or disconnect is needed.
  if (input.action === "instagramPreviewRenewal" || input.action === "instagramRenew") {
    if (input.action === "instagramRenew" && input.until <= Date.now()) throw changed();
    const token = source.token;
    if (!token)
      throw new InstagramError("Set ANRVS_IG_USER_TOKEN on the server and redeploy first.", 403);
    if (unlock(source.key, saved.account, row.secret) === token)
      throw new InstagramError("This token is already saved. Use a fresh Facebook user token.");
    const access = await discover(source, token, deadline);
    end(deadline);
    const { expires, allowed } = access;
    const account = access.accounts.find(a => a.id === saved.account.id && a.page === saved.account.page);
    if (!account || account.username !== saved.account.username)
      throw new InstagramError("The Instagram account or linked Page does not match. Nothing changed.");
    if (saved.allowed && !allowed)
      throw new InstagramError("Restore Instagram comment permission before renewing.", 403);
    if (expires <= Date.now() || expires <= saved.expires)
      throw new InstagramError("Use a valid token with a later access expiry.");
    if (input.action === "instagramPreviewRenewal") {
      const until = Math.min(expires, Date.now() + 300000);
      return {
        choices: [{ ...account, allowed, expires, until,
          proof: proof(source, actor, row.revision, account, access, until) }],
      };
    }
    if (input.until <= Date.now() ||
        proof(source, actor, row.revision, account, access, input.until) !== input.proof)
      throw changed();
    return {
      next: {
        revision,
        secret: seal(source.key, account, token),
        snapshot: { ...saved, account, allowed, expires },
      },
    };
  }
  if (saved.expires <= Date.now()) throw denied();
  const mediaIds =
    input.action === "instagramComments"
      ? [input.mediaId]
      : input.action === "instagramBatch"
        ? input.mediaIds
        : [];
  if (
    mediaIds.length &&
    (!saved.allowed || mediaIds.some((id) => !saved.media.some((m) => m.id === id)))
  )
    throw changed();
  const size = saved.windowSize ?? 12;
  const older = input.action === "instagramOlder";
  if (older && (size >= 48 || !(saved.moreMedia ?? (saved.limited && saved.media.length === 12))))
    throw changed();
  const token = unlock(source.key, saved.account, row.secret);
  const access = await discover(
    source,
    token,
    deadline,
    mediaIds.length ? saved.account.page : undefined,
  );
  const { expires, allowed } = access;
  if (
    !access.accounts.some(
      (a) =>
        a.id === saved.account.id &&
        a.page === saved.account.page &&
        a.username === saved.account.username,
    ) ||
    (saved.allowed && !allowed)
  )
    throw changed();
  const now = new Date().toISOString();
  const snapshot: IGSnapshot = { ...saved, allowed, expires };
  if (!mediaIds.length) {
    // Re-read a bounded window. Provider cursors and paging links never leave this request.
    const limit = older ? size + 12 : size;
    const result = await pages(
      source.read,
      saved.account.id + "/media",
      "id,owner,media_type,caption,timestamp,permalink,media_url,thumbnail_url,like_count,comments_count",
      token,
      deadline,
      limit / 12 + 1,
    );
    if (result.stalled && (older || saved.media.length > result.rows.length)) throw invalid();
    const unique = new Map<string, Media>();
    let limited = result.limited;
    for (const value of result.rows) {
      const checked = asset.safeParse(value);
      if (!checked.success || checked.data.owner.id !== saved.account.id) throw invalid();
      const m = checked.data;
      if (unique.has(m.id)) continue;
      if (unique.size >= limit) {
        limited = true;
        continue;
      }
      const prior = saved.media.find((p) => p.id === m.id);
      const link =
        m.permalink &&
        /^https:\/\/(?:www\.)?instagram\.com\/(?:p|reel|tv)\/[a-zA-Z0-9_-]+\/?$/.test(
          m.permalink,
        ) &&
        !m.permalink.includes(token)
          ? m.permalink
          : null;
      const type = ["IMAGE", "VIDEO", "CAROUSEL_ALBUM"].includes(m.media_type)
        ? m.media_type
        : "UNSUPPORTED";
      const url = type === "VIDEO" ? m.thumbnail_url : m.media_url;
      const thumb =
        type !== "UNSUPPORTED" && url && source.thumbnail && unique.size < 4
          ? await source.thumbnail(url, deadline)
          : null;
      unique.set(m.id, {
        id: m.id,
        type,
        link,
        likes: m.like_count,
        reported: m.comments_count,
        partial: prior?.partial ?? (prior?.checked ? saved.limited : false),
        date: new Date(m.timestamp).toISOString(),
        caption: clean(m.caption ?? "", token),
        thumb: unique.size < 4 ? (thumb ?? prior?.thumb ?? null) : null,
        comments: prior?.comments ?? null,
        checked: prior?.checked ?? null,
      });
    }
    if (result.limited && unique.size < saved.media.length) throw invalid();
    snapshot.media = [...unique.values()];
    snapshot.synced = now;
    snapshot.windowSize = limit;
    snapshot.moreMedia = limited && !result.stalled;
    snapshot.mediaPartial = limited;
    snapshot.limited = limited || snapshot.media.some((m) => m.partial);
  } else {
    const pageToken = access.pageToken;
    if (!pageToken || pageToken === token) throw denied();
    // Collect all requested threads before persisting a single revision.
    // A rejection on any post leaves the entire prior snapshot intact.
    for (const mediaId of mediaIds) {
      const result = await pages(
        source.read,
        mediaId + "/comments",
        "id,text,timestamp,hidden,media",
        pageToken,
        deadline,
      );
      const unique = new Map<string, Comment>();
      const hidden = new Set<string>();
      for (const value of result.rows) {
        const checked = comment.safeParse(value);
        if (!checked.success || checked.data.media.id !== mediaId) throw invalid();
        const c = checked.data;
        if (
          snapshot.media.some(
            (other) => other.id !== mediaId && other.comments?.some((old) => old.id === c.id),
          )
        )
          throw invalid();
        if (c.hidden) {
          hidden.add(c.id);
          unique.delete(c.id);
          continue;
        }
        if (!hidden.has(c.id) && !unique.has(c.id))
          unique.set(c.id, {
            id: c.id,
            text: c.text.includes(pageToken)
              ? "[Private details or link hidden]"
              : clean(c.text, token),
            date: new Date(c.timestamp).toISOString(),
          });
      }
      const comments = [...unique.values()].slice(0, 24);
      const partial = result.limited || unique.size > 24;
      snapshot.media = snapshot.media.map((m) =>
        m.id === mediaId ? { ...m, comments, checked: now, partial } : m,
      );
    }
    snapshot.limited = (saved.mediaPartial ?? saved.limited) || snapshot.media.some((m) => m.partial);
  }
  end(deadline);
  if (expires <= Date.now()) throw denied();
  return { next: { ...row, revision, snapshot } };
}
