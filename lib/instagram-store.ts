import { randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import type { Member } from "./desk";
import {
  InstagramError,
  instagramStep,
  graphReader,
  thumbnail,
  type IGRow,
  type IGSource,
  type IGView,
} from "./instagram";

// Preview is process-local and private to the signed-in session. No demo records in PostgreSQL.
const samples = new Map<string, { row: IGRow; until: number }>();
const sampleKey = randomBytes(32);
const sampleExpiry = Math.floor(Date.now() / 1000) + 86400 * 30;
const sample: IGSource = {
  app: "301",
  key: sampleKey,
  token: "sample-user-credential",
  async read(path, fields) {
    const timestamp = "2026-12-10T08:05:00Z";
    if (path === "debug_token")
      return {
        data: {
          app_id: "301",
          user_id: "11",
          type: "USER",
          is_valid: true,
          expires_at: sampleExpiry,
          scopes: [
            "pages_show_list",
            "pages_read_engagement",
            "instagram_basic",
            "instagram_manage_comments",
          ],
        },
      };
    if (path === "me/accounts")
      return {
        data: ["rail_demo", "station_demo"].map((username, n) => ({
          id: String(501 + n),
          instagram_business_account: { id: String(701 + n), username },
          ...(fields.includes("access_token") ? { access_token: "sample-page-credential" } : {}),
        })),
      };
    const [parent, kind] = path.split("/");
    if (kind === "media")
      return {
        data: [
          {
            id: parent + "1",
            owner: { id: parent },
            like_count: 8,
            comments_count: 2,
            media_type: "IMAGE",
            timestamp,
            caption:
              parent === "701"
                ? "टांडा में यात्री रेल सेवा पर आपकी राय क्या है?"
                : "स्टेशन पर पेयजल की सुविधा कैसी है?",
          },
          {
            id: parent + "2",
            owner: { id: parent },
            like_count: 0,
            comments_count: 2,
            media_type: "CAROUSEL_ALBUM",
            timestamp,
            caption: "सर्वे और निर्माण की मंज़ूरी अलग चरण हैं। आधिकारिक सूचना ज़रूर जाँचें।",
          },
        ],
      };
    const first = {
      id: parent + "1",
      media: { id: parent },
      timestamp,
      text: "आधिकारिक सूचना का लिंक कहाँ मिलेगा?",
    };
    return { data: [first, first, { ...first, id: parent + "2", text: "अगले अपडेट का इंतज़ार है।" }] };
  },
};
function liveSource(): IGSource | null {
  const {
    ANRVS_IG_KEY: key,
    ANRVS_IG_APP_ID: app,
    ANRVS_IG_APP_TOKEN: appToken,
    ANRVS_IG_USER_TOKEN: token,
  } = process.env;
  if (
    process.env.ANRVS_INSTAGRAM_READS !== "1" ||
    !key ||
    !/^[a-f0-9]{64}$/i.test(key) ||
    !app ||
    !/^\d{1,32}$/.test(app) ||
    !appToken ||
    !/^[!-~]{10,16384}$/.test(appToken)
  )
    return null;
  return {
    app,
    key: Buffer.from(key, "hex"),
    read: graphReader(appToken),
    thumbnail,
    token: token && /^[!-~]{10,16384}$/.test(token) ? token : undefined,
  };
}

export async function instagram(
  c: PoolClient,
  me: Member,
  session: string,
  recheck: () => Promise<Member>,
  input?: Record<string, unknown>,
): Promise<IGView> {
  if (me.role !== "Admin") throw new InstagramError("Admin access required.", 403);
  const demo = process.env.ANRVS_PREVIEW === "1";
  const source = demo ? sample : liveSource();
  const mode = demo ? "sample" : source ? "live" : "off";
  let row: IGRow;
  if (demo) {
    for (const [key, s] of samples) if (s.until <= Date.now()) samples.delete(key);
    const active = samples.get(session);
    if (active) active.until = Date.now() + 1800000;
    row = active?.row ?? { revision: 1, secret: null, snapshot: null };
  } else {
    if (
      !input &&
      !source &&
      !(await c.query("SELECT to_regclass('public.instagram_connection') AS name")).rows[0]?.name
    )
      return { mode: "off", revision: 1, snapshot: null };
    const sql = input
      ? "SELECT revision,snapshot,secret FROM instagram_connection WHERE slot=1"
      : "SELECT revision,snapshot FROM instagram_connection WHERE slot=1";
    const saved = await c.query(sql + (input ? " FOR UPDATE" : ""));
    row = saved.rows[0];
    if (!row) throw new InstagramError("Run local database setup first.", 503);
  }
  const view = (r: IGRow): IGView => ({ mode, revision: r.revision, snapshot: r.snapshot });
  if (!input) return view(row);
  if (input.mode !== mode)
    throw new InstagramError("Workspace mode changed. Reload Social accounts.");
  const { mode: _, ...body } = input;
  const result = await instagramStep(row, me.id, body, source).catch((error) => {
    if (error instanceof InstagramError) throw error;
    throw new InstagramError("Instagram could not be reached. Last snapshot preserved.", 502);
  });
  const current = await recheck();
  if (current.id !== me.id || current.role !== "Admin")
    throw new InstagramError("Please sign in again.", 403);
  const next = result.next;
  if (!next) return { ...view(row), choices: result.choices, notice: result.notice };
  if (demo) {
    if ((samples.get(session)?.row.revision ?? 1) !== row.revision)
      throw new InstagramError("Preview changed. Reload Social accounts.");
    if (samples.size >= 64 && !samples.has(session)) samples.delete(samples.keys().next().value!);
    samples.set(session, { row: next, until: Date.now() + 1800000 });
  } else {
    const updated = await c.query(
      `UPDATE instagram_connection SET revision=$1,snapshot=$2,secret=$3
      WHERE slot=1 AND revision=$4`,
      [next.revision, next.snapshot, next.secret, row.revision],
    );
    if (!updated.rowCount) throw new InstagramError("Connection changed. Reload Social accounts.");
  }
  return view(next);
}
