// Server only. No X write, background refresh, redirects or client-supplied endpoints.
import { get } from "node:https";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import type { Member } from "./desk";
import { z } from "zod";
import { privateReply } from "./moderation.mjs";

export class XError extends Error {
  status: number;
  constructor(message: string, status = 409) {
    super(message);
    this.status = status;
  }
}
const stale = () =>
  new XError("X account or selection changed. Reload the panel and check the account.");
const denied = () =>
  new XError("X access expired or a permission is missing. Use manual sharing or reconnect.", 403);
const invalid = () => new XError("Incomplete X response. The previous snapshot is unchanged.", 502);
const timeout = () => new XError("X read timed out. No automatic retry.", 504);
export function xFailure(code: number) {
  if (code === 401 || code === 403) return denied();
  if (code === 402)
    return new XError("X credits or API access unavailable. Use manual sharing.", 402);
  if (code === 429) return new XError("X rate limit reached. Try again later.", 429);
  return invalid();
}
const id = z.string().regex(/^[1-9][0-9]{0,18}$/);
const identity = z.object({
  id,
  username: z.string().regex(/^[A-Za-z0-9_]{1,15}$/),
  protected: z.literal(false),
});
type Account = { id: string; username: string; expires: number };
type Post = { id: string; text: string; created: string };
type Snapshot = { account: Account; posts: Post[]; synced: string | null; limited: boolean };
type Pending = Account & { actor: number; until: number };
export type XRow = {
  revision: number;
  pending: Pending | null;
  snapshot: Snapshot | null;
  secret: Buffer | null;
};
export type XView = {
  mode: "sample" | "live" | "off";
  revision: number;
  snapshot: Snapshot | null;
  pending: (Account & { until: number }) | null;
};
type Read = (token: string, deadline: number, user?: string, cursor?: string) => Promise<unknown>;
type Source = {
  key: Buffer;
  read: Read;
  grant?: { token: string; expires: number; scope: string };
};
const empty = (): XRow => ({ revision: 1, pending: null, snapshot: null, secret: null });

export const readX: Read = async (token, deadline, user, cursor) => {
  if (user !== undefined && !id.safeParse(user).success) throw stale();
  const url = new URL(
    user ? "https://api.x.com/2/users/" + user + "/tweets" : "https://api.x.com/2/users/me",
  );
  if (user) {
    url.searchParams.set("max_results", "5");
    url.searchParams.set("tweet.fields", "author_id,created_at");
    url.searchParams.set("exclude", "retweets,replies");
    if (cursor) url.searchParams.set("pagination_token", cursor);
  } else url.searchParams.set("user.fields", "protected");
  if (deadline <= Date.now()) throw timeout();
  return new Promise((resolve, reject) => {
    const request = get(url, { headers: { Authorization: "Bearer " + token } }, (response) => {
      if (response.statusCode !== 200) {
        reject(xFailure(response.statusCode ?? 0));
        response.destroy();
        return;
      }
      const chunks: Buffer[] = [];
      let bytes = 0;
      response.on("data", (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > 512 * 1024) {
          reject(invalid());
          response.destroy();
        } else chunks.push(chunk);
      });
      response.on("error", () => reject(invalid()));
      response.on("end", () => {
        if (!response.complete) return reject(invalid());
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        } catch {
          reject(invalid());
        }
      });
    });
    const timer = setTimeout(
      () => {
        reject(timeout());
        request.destroy();
      },
      Math.max(1, deadline - Date.now()),
    );
    request.on("close", () => clearTimeout(timer));
    request.on("error", () => reject(invalid()));
  });
};
function seal(key: Buffer, account: Account, token: string) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from("x:" + account.id + ":" + account.expires));
  const body = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}
function unlock(key: Buffer, account: Account, secret: Buffer) {
  try {
    const d = createDecipheriv("aes-256-gcm", key, secret.subarray(0, 12));
    d.setAAD(Buffer.from("x:" + account.id + ":" + account.expires));
    d.setAuthTag(secret.subarray(12, 28));
    return Buffer.concat([d.update(secret.subarray(28)), d.final()]).toString("utf8");
  } catch {
    throw denied();
  }
}
function checkTime(expires: number, deadline: number) {
  if (!Number.isSafeInteger(expires) || expires <= Date.now() || expires > 8.64e15) throw denied();
  if (deadline <= Date.now()) throw timeout();
}
const page = z.object({
  data: z
    .array(
      z.object({
        id,
        author_id: id,
        text: z.string(),
        created_at: z.iso.datetime({ offset: true }),
      }),
    )
    .max(5)
    .optional(),
  meta: z.object({
    result_count: z.number().int().min(0).max(5),
    next_token: z.string().min(1).max(2048).optional(),
  }),
  errors: z.array(z.unknown()).max(0).optional(),
});
const opts = { revision: z.number().int().positive(), acceptCost: z.boolean().optional() };
const commands = z.discriminatedUnion("action", [
  z.object({ ...opts, action: z.literal("xPreview") }).strict(),
  z
    .object({ ...opts, action: z.literal("xConnect"), accountId: id, confirm: z.literal(true) })
    .strict(),
  z.object({ ...opts, action: z.literal("xSync"), accountId: id }).strict(),
  z
    .object({ ...opts, action: z.literal("xDisconnect"), accountId: id, confirm: z.literal(true) })
    .strict(),
]);

export async function xStep(
  row: XRow,
  me: Member,
  raw: unknown,
  source: Source | null,
  mode: XView["mode"],
): Promise<XRow> {
  if (me.role !== "Admin") throw denied();
  const p = commands.safeParse(raw);
  if (!p.success) throw new XError("Invalid X action or missing confirmation.", 400);
  const cmd = p.data,
    revision = row.revision + 1,
    saved = row.snapshot;
  if (cmd.revision !== row.revision) throw stale();
  if (cmd.action === "xDisconnect") {
    if (cmd.accountId !== (saved?.account.id ?? row.pending?.id)) throw stale();
    return { ...empty(), revision };
  }
  if (!source || mode === "off" || (mode === "live" && !cmd.acceptCost))
    throw new XError("X reads are off or cost confirmation is missing. Use the manual tools.", 403);
  const deadline = Date.now() + 12000;
  let token: string, expires: number;
  if (cmd.action === "xSync") {
    if (!saved || !row.secret || saved.account.id !== cmd.accountId) throw stale();
    expires = saved.account.expires;
    token = unlock(source.key, saved.account, row.secret);
  } else {
    if (saved) throw stale();
    const g = source.grant;
    if (
      !g ||
      !/^[!-~]{12,8192}$/.test(g.token) ||
      g.scope.trim().split(/\s+/).sort().join(" ") !== "tweet.read users.read"
    )
      throw denied();
    token = g.token;
    expires = g.expires;
    if (
      cmd.action === "xConnect" &&
      (!row.pending ||
        row.pending.actor !== me.id ||
        cmd.accountId !== row.pending.id ||
        expires !== row.pending.expires ||
        Date.now() >= row.pending.until)
    )
      throw stale();
  }
  checkTime(expires, deadline);
  const read = async (account?: string, cursor?: string) => {
    checkTime(expires, deadline);
    try {
      const result = await source.read(token, deadline, account, cursor);
      checkTime(expires, deadline);
      return result;
    } catch (error) {
      if (error instanceof XError) throw error;
      throw invalid();
    }
  };
  const profile = z
    .object({ data: identity, errors: z.array(z.unknown()).max(0).optional() })
    .safeParse(await read());
  if (!profile.success)
    throw new XError(
      "Cannot verify a public X account. Check the user grant or use manual sharing.",
      403,
    );
  const { id: accountId, username } = profile.data.data;
  if (username.includes(token)) throw invalid();
  const account = { id: accountId, username, expires };
  if (cmd.action === "xPreview")
    return {
      ...empty(),
      revision,
      pending: { ...account, actor: me.id, until: Math.min(expires, Date.now() + 300000) },
    };
  if (accountId !== cmd.accountId) throw stale();
  if (cmd.action === "xConnect") {
    if (!row.pending || row.pending.username !== username || Date.now() >= row.pending.until)
      throw stale();
    return {
      revision,
      secret: seal(source.key, account, token),
      pending: null,
      snapshot: { account, posts: [], limited: false, synced: null },
    };
  }
  if (!saved || saved.account.username !== username) throw stale();
  const posts = new Map<string, Post>(),
    seen = new Set<string>();
  let cursor: string | undefined;
  for (let n = 0; n < 2; n++) {
    const response = page.safeParse(await read(accountId, cursor));
    if (!response.success) throw invalid();
    const { data = [], meta } = response.data;
    if (meta.result_count !== data.length || (!data.length && meta.next_token)) throw invalid();
    for (const post of data) {
      if (post.author_id !== accountId) throw invalid();
      if (posts.has(post.id)) continue;
      const masked =
        post.text.includes(token) ||
        privateReply(post.text) ||
        /(?:access_token=|@[a-zA-Z0-9_])/i.test(post.text);
      posts.set(post.id, {
        id: post.id,
        created: post.created_at,
        text: masked
          ? "[Possible personal details hidden]"
          : Array.from(post.text).slice(0, 500).join(""),
      });
    }
    cursor = meta.next_token;
    if (!cursor || seen.has(cursor)) break;
    seen.add(cursor);
  }
  return {
    ...row,
    revision,
    snapshot: {
      account,
      posts: [...posts.values()],
      limited: !!cursor,
      synced: new Date().toISOString(),
    },
  };
}

// Only explicit opt-in enables an external request. Preview always uses samples.
const demo: Source = {
  key: randomBytes(32),
  grant: {
    token: "offline-example-session",
    scope: "tweet.read users.read",
    expires: Date.now() + 86400000 * 30,
  },
  async read(_token, _deadline, user, cursor) {
    if (!user) return { data: { id: "3201", username: "rail_sample", protected: false } };
    const first = {
      id: "320101",
      author_id: user,
      created_at: "2026-12-12T08:10:00Z",
      text: "टांडा स्टेशन पर यात्रियों की प्राथमिकता क्या है? 🚆",
    };
    const second = {
      ...first,
      id: "320102",
      created_at: "2026-12-11T10:20:00Z",
      text: "कृपया प्लेटफ़ॉर्म की सुविधाओं पर अपनी राय दें।",
    };
    return cursor
      ? { data: [first, second], meta: { result_count: 2 } }
      : { data: [first], meta: { result_count: 1, next_token: "page2" } };
  },
};
const sessions = new Map<string, { row: XRow; until: number }>();
function configured(): Source | null {
  const env = process.env;
  if (env.ANRVS_X_READS !== "1" || !/^[a-f0-9]{64}$/i.test(env.ANRVS_X_KEY ?? "")) return null;
  const token = env.ANRVS_X_USER_TOKEN;
  return {
    key: Buffer.from(env.ANRVS_X_KEY!, "hex"),
    read: readX,
    grant: token
      ? {
          token,
          expires: Date.parse(env.ANRVS_X_EXPIRES_AT ?? ""),
          scope: env.ANRVS_X_SCOPES ?? "",
        }
      : undefined,
  };
}
export async function xAccount(
  c: PoolClient,
  me: Member,
  session: string,
  recheck: () => Promise<Member>,
  input?: Record<string, unknown>,
): Promise<XView> {
  if (me.role !== "Admin") throw new XError("Admin access required.", 403);
  const sample = process.env.ANRVS_PREVIEW === "1";
  const source = sample ? demo : configured();
  const mode = sample ? "sample" : source ? "live" : "off";
  let row: XRow;
  if (sample) {
    for (const [k, v] of sessions) if (v.until <= Date.now()) sessions.delete(k);
    const entry = sessions.get(session);
    if (entry) entry.until = Date.now() + 1800000;
    row = entry?.row ?? empty();
  } else {
    if (!(await c.query("SELECT to_regclass('public.x_connection') AS name")).rows[0]?.name) {
      if (input) throw new XError("X storage is unavailable. Use manual sharing.", 403);
      return { mode: "off", revision: 1, snapshot: null, pending: null };
    }
    row = (
      await c.query(
        "SELECT revision,pending,snapshot,secret FROM x_connection WHERE slot=1" +
          (input ? " FOR UPDATE" : ""),
      )
    ).rows[0];
    if (!row) throw stale();
  }
  if (input) {
    const { mode: requested, ...body } = input;
    if (mode !== requested) throw stale();
    const next = await xStep(row, me, body, source, mode);
    const current = await recheck();
    if (current.id !== me.id || current.role !== "Admin") throw denied();
    if (sample) {
      if ((sessions.get(session)?.row.revision ?? 1) !== row.revision) throw stale();
      if (sessions.size >= 64 && !sessions.has(session))
        sessions.delete(sessions.keys().next().value!);
      sessions.set(session, { row: next, until: Date.now() + 1800000 });
    } else {
      const update = await c.query(
        "UPDATE x_connection SET revision=$1,pending=$2,snapshot=$3,secret=$4 WHERE slot=1 AND revision=$5",
        [next.revision, next.pending, next.snapshot, next.secret, row.revision],
      );
      if (update.rowCount !== 1) throw stale();
    }
    row = next;
  }
  const pending =
    row.pending?.actor === me.id && row.pending.until > Date.now() ? row.pending : null;
  return {
    mode,
    revision: row.revision,
    snapshot: row.snapshot,
    pending: pending
      ? {
          id: pending.id,
          username: pending.username,
          expires: pending.expires,
          until: pending.until,
        }
      : null,
  };
}
