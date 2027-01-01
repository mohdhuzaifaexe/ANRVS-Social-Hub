import type { PoolClient } from "pg";
import { z } from "zod";

const key = z.string().max(80).refine(s => !s.includes("\0"));
const id = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.int32().positive());
const fields = `a.id,a.station,a.crop_of,a.crop_rect,a.uploader,a.filename,a.caption,a.alt,
  a.format,a.width,a.height,a.bytes,a.uploaded,a.revision,m.name AS writer`;
const crops = "EXISTS (SELECT 1 FROM media child WHERE child.crop_of=a.id)";
const used = "(" + crops + " OR EXISTS (SELECT 1 FROM item_media i WHERE i.media_id=a.id))";
const size = 12;

// All reads share the authenticated GET transaction and its repeatable-read snapshot.
export async function mediaPage(c: PoolClient, params: URLSearchParams) {
  const page = id.parse(params.get("mediaPage"));
  const station = key.parse(params.get("station") ?? "");
  const author = params.get("author");
  const usage = z.enum(["", "free", "used"]).parse(params.get("usage") ?? "");
  const q = z.string().trim().max(256).refine(s => !s.includes("\0")).parse(params.get("q") ?? "");
  const post = params.has("forPost") ? key.parse(params.get("forPost")) : null;
  const omit = z.array(id).max(4).parse(params.getAll("exclude"));
  const args = [station, author ? id.parse(author) : null, usage, q, post, omit];
  const from = `FROM media a JOIN members m ON m.id=a.uploader LEFT JOIN stations s ON s.station=a.station
    WHERE ($1='' OR COALESCE(a.station,'*')=$1)
    AND ($2::int IS NULL OR a.uploader=$2)
    AND ($3='' OR ($3='used')=${used})
    AND ($4='' OR strpos(lower(concat_ws(' ',a.filename,a.alt,a.caption,m.name,COALESCE(s.name,'General'))),lower($4))>0)
    AND ($5::text IS NULL OR a.station IS NULL OR a.station=$5)
    AND NOT (a.id=ANY($6::int[]))`;
  const total = (await c.query("SELECT count(*)::int AS n " + from, args)).rows[0].n;
  const current = Math.max(1, Math.min(page, Math.ceil(total / size)));
  const rows = (await c.query(`SELECT ${fields},${used} AS used,${crops} AS "hasCrops"
    ${from} ORDER BY a.uploaded DESC,a.id DESC LIMIT $7 OFFSET $8`,
    [...args, size, (current - 1) * size])).rows;
  return { rows, total, page: current, size };
}

// Keep images needed by existing post previews and an open draft, even off the first page.
export async function mediaSummary(c: PoolClient, params: URLSearchParams) {
  const keep = z.array(id).max(5).parse(params.getAll("keepImage"));
  const mediaStats = (await c.query(`SELECT count(*)::int AS total, COALESCE(sum(bytes),0)::float8 AS bytes,
    ARRAY(SELECT DISTINCT station FROM media WHERE station IS NOT NULL) AS stations FROM media`)).rows[0];
  const media = (await c.query(`SELECT ${fields} FROM media a JOIN members m ON m.id=a.uploader
    WHERE a.id IN (SELECT id FROM media ORDER BY uploaded DESC,id DESC LIMIT 12)
       OR a.id=ANY($1::int[]) OR EXISTS (SELECT 1 FROM item_media i WHERE i.media_id=a.id)
    ORDER BY a.uploaded DESC,a.id DESC`, [keep])).rows;
  return { media, mediaStats };
}
