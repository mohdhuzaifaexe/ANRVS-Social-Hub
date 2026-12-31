// Server-only CSV adapter. No Tracker credentials, remote access or social actions.
import { createHash, randomUUID } from "node:crypto";
import { isIP } from "node:net";
import type { PoolClient } from "pg";
import { z } from "zod";
import type { Member } from "./desk";

export class TrackerError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}
const system = "ANRVS Railway Tracker";
const header = "external_id,station_code,record_type,title,document_date,source_url,updated_at";
const conflict = () =>
  new TrackerError("The preview changed. Preview the CSV again before importing.", 409);
type Station = { station: string; code: string; name: string };
type Payload = {
  id: string;
  station: string;
  code: string;
  kind: "Issue" | "Demand" | "Project";
  title: string;
  date: string;
  url: string;
  updated: string;
};
type Link = {
  topic: string;
  payload: Payload;
  active: boolean;
  revision: number;
  local_title: string;
};
type Change = {
  topic: string;
  revision: number;
  before: Payload | null;
  wasActive: boolean;
  after: Payload;
};
export type PreviewRow = {
  row: number;
  id: string;
  code: string;
  kind: string;
  title: string;
  date: string;
  url: string;
  updated: string;
  status: "New" | "Duplicate" | "Conflict" | "Invalid";
  reason: string;
  eligible: boolean;
  station?: string;
  name?: string;
  previous?: Payload;
  revision?: number;
  localTitle?: string;
};
export type Preview = { rows: PreviewRow[]; stamp: string; ready: boolean };
export type Batch = {
  id: string;
  created_at: string;
  actor: string;
  rolled_back_at: string | null;
  count: number;
  items: { id: string; title: string; code: string; revision: number }[];
};

function parse(csv: string) {
  if (Buffer.byteLength(csv) > 24576) throw new TrackerError("Choose a UTF-8 CSV up to 24 KiB.");
  const text = csv.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (/[\u0000\uFFFD]/u.test(text)) throw new TrackerError("Check the CSV encoding. Use UTF-8.");
  const lines: string[][] = [];
  let fields: string[] = [],
    field = "",
    quoted = false,
    closed = false;
  const bad = () => new TrackerError("Check the CSV quoting and the seven columns.");
  for (let i = 0; i <= text.length; i++) {
    const char = text[i] ?? "\n";
    if (quoted) {
      if (char !== '"') field += char;
      else if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (char === "," || char === "\n") {
      fields.push(field.trim());
      field = "";
      closed = false;
      if (fields.length > 7) throw bad();
      if (char === "\n") {
        if (fields.length > 1 || fields[0]) lines.push(fields);
        fields = [];
      }
    } else if (closed) throw bad();
    else if (char === '"') {
      if (field) throw bad();
      quoted = true;
    } else field += char;
  }
  if (quoted) throw bad();
  const names = lines.shift() ?? [];
  const columns = header.split(",").map((name) => names.indexOf(name));
  if (names.length !== 7 || columns.includes(-1))
    throw new TrackerError("CSV headings must match: " + header);
  if (!lines.length || lines.length > 100) throw new TrackerError("Choose 1–100 data rows.");
  return lines.map((fields) => ({
    complete: fields.length === 7,
    values: columns.map((i) => fields[i] ?? ""),
  }));
}

function publicLink(value: string) {
  if (!value) return true;
  if (
    value.length > 1200 ||
    !/^https:\/\/[a-z0-9.-]+(?:[/?#]|$)/i.test(value) ||
    /[\s\\]|%(?![0-9a-f]{2})/iu.test(value)
  )
    return false;
  try {
    const url = new URL(value),
      host = url.hostname;
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !isIP(host) &&
      host.length <= 253 &&
      /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(host) &&
      !/\.(?:internal|localhost|local|lan|home|invalid)$/i.test(host) &&
      !Array.from(url.searchParams.keys()).some((k) =>
        /token|password|secret|signature|api[_-]?key/i.test(k),
      )
    );
  } catch {
    return false;
  }
}
function day(value: string) {
  return (
    /^\d{4}-\d\d-\d\d$/.test(value) &&
    value >= "0001-01-01" &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}
function time(value: string) {
  if (
    !day(value.slice(0, 10)) ||
    !/^.{10}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.test(
      value,
    )
  )
    return NaN;
  return Date.parse(value);
}
export function classify(
  csv: string,
  stations: Station[],
  links: Link[],
  today: string,
): PreviewRow[] {
  const data = parse(csv);
  const unique = new Map<string, Set<string>>();
  for (const { values, complete } of data) {
    const id = values[0],
      set = unique.get(id) ?? new Set<string>();
    set.add(JSON.stringify([complete, values]));
    unique.set(id, set);
  }
  const seen = new Set<string>();
  const existing = new Map(links.map((x) => [x.payload.id, x]));
  return data.map(({ values, complete }, i) => {
    const [id, rawCode, rawKind, title, date, url, updated] = values;
    const code = rawCode.toUpperCase();
    const kind = (["Issue", "Demand", "Project"] as const).find(
      (k) => k.toLowerCase() === rawKind.toLowerCase(),
    );
    const row: PreviewRow = {
      row: i + 1,
      id,
      code,
      kind: kind ?? rawKind,
      title,
      date,
      url,
      updated,
      status: "Invalid",
      eligible: false,
      reason: "",
    };
    const fail = (reason: string) => ({ ...row, reason });
    if (!complete || !/^([a-zA-Z0-9][a-zA-Z0-9._:-]{0,79})$/.test(id))
      return fail("Check all columns and the external ID.");
    if (unique.get(id)!.size > 1)
      return { ...row, status: "Conflict", reason: "Different rows share this ID. Fix the CSV." };
    if (
      !kind ||
      !title ||
      title.length > 140 ||
      /^[=+@-]|[\p{Cc}\u202A-\u202E\u2066-\u2069]/u.test(title)
    )
      return fail("Use Issue, Demand or Project and a plain title of 1–140 characters.");
    if (date && (!day(date) || date > today)) return fail("Use a valid document date up to today.");
    if (!Number.isFinite(time(updated))) return fail("Use an ISO timestamp with a time zone.");
    if (!publicLink(url))
      return fail("Use a public HTTPS source without credentials or private tokens.");
    const matches = stations.filter((s) => s.code.toUpperCase() === code);
    if (matches.length !== 1) return fail("Station code is unknown or ambiguous.");
    row.station = matches[0].station;
    row.name = matches[0].name;
    if (seen.has(id)) return { ...row, status: "Duplicate", reason: "Repeated row in this file." };
    seen.add(id);
    const last = existing.get(id);
    if (!last) return { ...row, status: "New", eligible: true, reason: "New station record." };
    const old = last.payload;
    row.previous = old;
    row.revision = last.revision;
    row.localTitle = last.local_title;
    row.status = "Conflict";
    if (old.station !== row.station || old.kind !== kind)
      return fail("Station or type changed. Reconcile the Tracker record first.");
    const same = old.url === url && old.title === title && old.date === date;
    if (last.active && same)
      return {
        ...row,
        status: "Duplicate",
        reason: "Already imported. Local edits stay unchanged.",
      };
    if (time(updated) < time(old.updated) || (!same && time(updated) === time(old.updated)))
      return fail("A correction must have a newer source timestamp.");
    return {
      ...row,
      eligible: true,
      reason: !last.active
        ? "Archived ID. Review before restoring."
        : old.url !== url
          ? "Source URL changed. Review both links."
          : "Changed record. Review before adding a revision.",
    };
  });
}

const csv = z.string().min(1).max(24576);
const request = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("trackerHistory") }),
  z.strictObject({ action: z.literal("trackerPreview"), csv }),
  z.strictObject({
    action: z.literal("trackerImport"),
    csv,
    confirm: z.literal(true),
    stamp: z.string().length(64),
    rows: z.array(z.number().int().min(1).max(100)).min(1).max(100),
  }),
  z.strictObject({ action: z.literal("trackerUndo"), batch: z.uuid(), confirm: z.literal(true) }),
]);

export async function trackerReady(c: PoolClient) {
  return !!(await c.query("SELECT to_regclass('public.tracker_links') AS name")).rows[0].name;
}

async function append(c: PoolClient, actor: number, batch: string, change: Change, undo = false) {
  const { topic, revision, before, wasActive, after } = change;
  const data = undo && before ? before : after;
  const operation = undo ? (wasActive ? "Restore" : "Archive") : "Import";
  const meta = { system, batch, operation, ...data };
  if (revision === 1 && !undo) {
    await c.query(
      `INSERT INTO station_log
   (topic,revision,station,author,actor,kind,title,status,notes,evidence,reference,source,source_checked,tracker)
   VALUES($1,1,$2,$3,$3,$4,$5,$6,'','None','','',false,$7)`,
      [
        topic,
        data.station,
        actor,
        data.kind,
        data.title,
        data.kind === "Issue" ? "Reported" : "Proposed",
        meta,
      ],
    );
  } else {
    // Restore from the immutable pre-import revision. Never reinstate its document check.
    const source = undo && !wasActive ? revision : revision - 1;
    const written = await c.query(
      `INSERT INTO station_log
    (topic,revision,station,author,actor,kind,title,status,notes,evidence,reference,source,document_date,follow_up,source_checked,tracker)
    SELECT topic,$2,station,author,$3,kind,COALESCE($4::text,title),status,notes,evidence,reference,source,document_date,follow_up,false,$5
    FROM station_log WHERE topic=$1 AND revision=$6`,
      [topic, undo ? revision + 1 : revision, actor, undo ? null : data.title, meta, source],
    );
    if (written.rowCount !== 1) throw conflict();
    // Preserve local details, but never carry a second person's review to a new revision.
    if ((await c.query("SELECT to_regclass('public.station_proof') AS proof")).rows[0].proof) {
      await c.query(
        `INSERT INTO station_proof(topic,revision,issuer,page_ref,excerpt,claim_type,issue_owner,
          original_post,correction_url,resolution_proof)
         SELECT topic,$2,issuer,page_ref,excerpt,claim_type,issue_owner,
          original_post,correction_url,resolution_proof FROM station_proof
         WHERE topic=$1 AND revision=$3`, [topic, undo ? revision + 1 : revision, source],
      );
    }
  }
  if (!before && !undo) {
    await c.query(
      "INSERT INTO tracker_links(source_system,external_id,topic,payload,active) VALUES($1,$2,$3,$4,true)",
      [system, data.id, topic, data],
    );
  } else {
    const changed = await c.query(
      "UPDATE tracker_links SET payload=$1,active=$2 WHERE topic=$3 AND source_system=$4 AND external_id=$5",
      [data, !undo || wasActive, topic, system, data.id],
    );
    if (!changed.rowCount) throw conflict();
  }
}

// Called inside the Hub transaction. Only the submitted CSV is parsed, never a supplied path or URL.
export async function tracker(c: PoolClient, me: Member, raw: unknown, today: string) {
  if (me.role !== "Admin") throw new TrackerError("Only admins can manage Tracker imports.", 403);
  const input = request.parse(raw);
  const ready = await trackerReady(c);
  if (input.action === "trackerHistory") {
    if (!ready) return { ready, batches: [] };
    const batches = (
      await c.query(`SELECT b.id,b.created_at,m.name AS actor,b.rolled_back_at,b.entries
    FROM tracker_batches b JOIN members m ON m.id=b.actor ORDER BY b.created_at DESC,b.id DESC LIMIT 50`)
    ).rows.map(({ entries, ...b }) => ({
      ...b,
      count: entries.length,
      items: entries.map(({ after, revision }: Change) => ({
        id: after.id,
        title: after.title,
        code: after.code,
        revision,
      })),
    }));
    return { ready, batches };
  }
  const writing = input.action !== "trackerPreview";
  if (writing) {
    if (!ready)
      throw new TrackerError(
        "Database setup is required before importing. Preview is still available.",
        409,
      );
    await c.query("LOCK TABLE tracker_links IN SHARE ROW EXCLUSIVE MODE");
  }
  if (input.action === "trackerUndo") {
    const batch = input.batch;
    const entries: Change[] | undefined = (
      await c.query(
        "SELECT entries FROM tracker_batches WHERE id=$1 AND rolled_back_at IS NULL FOR UPDATE",
        [batch],
      )
    ).rows[0]?.entries;
    if (!entries) throw new TrackerError("Batch unavailable or already rolled back.", 409);
    for (const change of entries) {
      const last = (
        await c.query(
          "SELECT revision FROM station_log WHERE topic=$1 ORDER BY revision DESC LIMIT 1",
          [change.topic],
        )
      ).rows[0];
      if (last?.revision !== change.revision)
        throw new TrackerError("A record changed after import. The entire batch was kept.", 409);
      await append(c, me.id, batch, change, true);
    }
    await c.query("UPDATE tracker_batches SET rolled_back_at=now(),rolled_back_by=$1 WHERE id=$2", [
      me.id,
      batch,
    ]);
    await c.query("INSERT INTO events(actor,action) VALUES($1,$2)", [
      me.id,
      "rolled back Tracker batch " + batch,
    ]);
    return { batch, undone: entries.length };
  }
  const stations: Station[] = (
    await c.query(
      "SELECT station,code,name FROM stations ORDER BY station" + (writing ? " FOR SHARE" : ""),
    )
  ).rows;
  const ids = parse(input.csv).map((r) => r.values[0]);
  const links: Link[] = ready
    ? (
        await c.query(
          `SELECT t.topic,t.active,t.payload,l.revision,l.title AS local_title
   FROM tracker_links t CROSS JOIN LATERAL
    (SELECT revision,title FROM station_log WHERE topic=t.topic ORDER BY revision DESC LIMIT 1) l
   WHERE t.source_system=$1 AND t.external_id=ANY($2::text[])`,
          [system, ids],
        )
      ).rows
    : [];
  const rows = classify(input.csv, stations, links, today);
  const stamp = createHash("sha256")
    .update(JSON.stringify([me.id, ready, input.csv, rows]))
    .digest("hex");
  if (input.action === "trackerPreview") return { ready, rows, stamp };
  if (input.stamp !== stamp || new Set(input.rows).size !== input.rows.length) throw conflict();
  const batch = randomUUID(),
    entries: Change[] = [];
  for (const index of input.rows) {
    const row = rows[index - 1];
    if (!row?.eligible || !row.station) throw conflict();
    if (row.id.startsWith("ANRVS-DEMO-")) throw new TrackerError("Sample rows are preview only.");
    const last = links.find((l) => l.payload.id === row.id);
    const { id, station, code, title, date, url, updated } = row;
    const after = {
      id,
      station,
      code,
      title,
      date,
      url,
      updated,
      kind: row.kind as Payload["kind"],
    };
    const change = {
      topic: last?.topic ?? randomUUID(),
      revision: (last?.revision ?? 0) + 1,
      before: last?.payload ?? null,
      wasActive: last?.active ?? false,
      after,
    };
    await append(c, me.id, batch, change);
    entries.push(change);
  }
  await c.query("INSERT INTO tracker_batches(id,actor,entries) VALUES($1,$2,$3)", [
    batch,
    me.id,
    JSON.stringify(entries),
  ]);
  await c.query("INSERT INTO events(actor,action) VALUES($1,$2)", [
    me.id,
    "imported " + entries.length + " Tracker records · " + batch,
  ]);
  const created = entries.filter((e) => !e.before).length;
  return {
    batch,
    created,
    revised: entries.length - created,
    skipped: rows.length - entries.length,
  };
}
