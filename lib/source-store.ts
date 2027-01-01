import type { PoolClient } from "pg";
import { z } from "zod";
import { independentlyReviewed } from "./evidence";
import { correctionBody, type SourceRef } from "./source-review";
import type { Entry, Member, Item } from "./desk";

export class SourceError extends Error {
  status = 409;
}
export async function sourcesReady(c: PoolClient) {
  return !!(await c.query(`SELECT to_regclass('item_sources') IS NOT NULL AND
    to_regclass('source_decisions') IS NOT NULL AND to_regclass('station_proof') IS NOT NULL AS ready`)).rows[0].ready;
}
export const refSchema = z.object({ topic: z.string().min(1).max(80), revision: z.int32().positive() });

async function readSource(c: PoolClient, station: string, ref: SourceRef, historical = false) {
  // Serialize with station editor and Tracker updates. Keep the exact topic, never match on title.
  await c.query("SELECT 1 FROM stations WHERE station=$1 FOR UPDATE", [station]);
  const row: Entry | undefined = (await c.query(`SELECT l.*,to_jsonb(p) AS proof FROM station_log l
    LEFT JOIN station_proof p USING(topic,revision)
    WHERE l.topic=$1 AND l.station=$2 AND ($3::int IS NULL OR l.revision=$3)
    AND NOT EXISTS (SELECT 1 FROM tracker_links t WHERE t.topic=l.topic AND NOT t.active)
    ORDER BY l.revision DESC LIMIT 1`, [ref.topic,station,historical ? ref.revision : null])).rows[0];
  if (!row || row.revision !== ref.revision || row.tracker?.operation === "Archive")
    throw new SourceError("The station source changed or is unavailable. Refresh and select it again.");
  return row;
}

export async function bindSource(c: PoolClient, id: number, station: string, source: string,
  ref: SourceRef | null | undefined, editing: boolean) {
  if (!editing && !ref) return;
  if (!await sourcesReady(c)) {
    if (ref) throw new SourceError("Run local database setup to link sources.");
    return;
  }
  const old = editing ? (await c.query("SELECT * FROM item_sources WHERE item=$1",[id])).rows[0] : null;
  if (old && ref === undefined)
    throw new SourceError("Refresh to check the linked source before editing.");
  if (editing && (await c.query("SELECT 1 FROM source_decisions WHERE correction=$1",[id])).rowCount) {
    if (!ref || old?.topic !== ref.topic)
      throw new SourceError("Keep the correction linked to the original topic.");
  }
  if (!ref) {
    if (old) await c.query("DELETE FROM item_sources WHERE item=$1",[id]);
    return;
  }
  const entry = await readSource(c, station, ref);
  if (entry.source && entry.source !== source)
    throw new SourceError("Use the selected record’s public link or clear the record selection.");
  await c.query(`INSERT INTO item_sources(item,topic,revision) VALUES($1,$2,$3)
    ON CONFLICT(item) DO UPDATE SET topic=excluded.topic,revision=excluded.revision`, [id,ref.topic,ref.revision]);
}

export async function checkLinkedSource(c: PoolClient, item: Item) {
  if (!await sourcesReady(c)) return;
  const ref = (await c.query(`SELECT s.*,d.correction FROM item_sources s
    LEFT JOIN source_decisions d ON d.correction=s.item WHERE s.item=$1`, [item.id])).rows[0];
  if (!ref) return;
  const latest = await readSource(c, item.station, ref);
  if (ref.correction && !independentlyReviewed(latest))
    throw new SourceError("Independently review the current source before submitting or approving this correction.");
}

export async function decideSource(c: PoolClient, item: Item, me: Member, input: unknown) {
  if (!await sourcesReady(c)) throw new SourceError("Run local database setup first.");
  const { ref, decision } = z.object({ ref: refSchema, confirm: z.literal(true),
    decision: z.enum(["Link", "Keep", "Correct"]) }).parse(input);
  if (item.state !== "Shared") throw new SourceError("Open a shared post or reply.");
  const old = (await c.query("SELECT * FROM item_sources WHERE item=$1",[item.id])).rows[0];
  if (decision === "Link") {
    if (old) throw new SourceError("A source is already linked. Refresh the workspace.");
    const entry = await readSource(c, item.station, ref, true);
    if (item.source && item.source !== entry.source)
      throw new SourceError("This revision does not match the original public link.");
    await c.query("INSERT INTO item_sources(item,topic,revision) VALUES($1,$2,$3)",[item.id,ref.topic,ref.revision]);
    return { id: item.id, label: "linked historical source v" + ref.revision };
  }
  if (!old || old.topic !== ref.topic || old.revision >= ref.revision)
    throw new SourceError("Choose a newer revision of the linked topic.");
  const current = await readSource(c, item.station, ref);
  if (!independentlyReviewed(current))
    throw new SourceError("Independently review this document revision in Stations first.");
  if ((await c.query("SELECT 1 FROM source_decisions WHERE item=$1 AND topic=$2 AND revision=$3",
    [item.id,ref.topic,ref.revision])).rowCount)
    throw new SourceError("Already reviewed. Refresh the workspace.");
  let correction = null;
  if (decision === "Correct") {
    correction = (await c.query(`INSERT INTO items(author,kind,station,platform,category,title,body,source)
      VALUES($1,'Post',$2,$3,'Feedback',$4,$5,$6) RETURNING id`,
      [me.id,item.station,item.platform,"Correction for #" + item.id + " · v" + ref.revision,
        correctionBody(current.proof?.claim_type ?? ""),current.source])).rows[0].id;
    await c.query("INSERT INTO item_sources(item,topic,revision) VALUES($1,$2,$3)",[correction,ref.topic,ref.revision]);
  }
  await c.query(`INSERT INTO source_decisions(item,topic,revision,actor,correction) VALUES($1,$2,$3,$4,$5)`,
    [item.id,ref.topic,ref.revision,me.id,correction]);
  return { id: correction ?? item.id, label: "checked source v" + ref.revision +
    (correction ? " · drafted correction #" + correction : " · no correction needed") };
}
