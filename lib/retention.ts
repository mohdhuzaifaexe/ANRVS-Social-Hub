import type { PoolClient } from "pg";

export type RetentionReport = {
  cutoff: string;
  sessions: number;
  invites: number;
  images: number;
  bytes: string;
  history: number;
  open: number;
  unresolved: number;
};

// Aggregate only. The admin supplies a hypothetical age for this one request.
export async function retentionPreview(c: PoolClient, days: number, hasProof: boolean) {
  // Preview also supports pre-034A databases. Never refer to an absent proof table.
  const protectProof = hasProof ? `AND NOT EXISTS (
    SELECT FROM station_proof p
    WHERE concat_ws(' ',p.issuer,p.page_ref,p.excerpt,p.original_post,p.correction_url,p.resolution_proof)
      ~* ('image='||m.id||'([^0-9]|$)')
       OR strpos(lower(concat_ws(' ',p.issuer,p.page_ref,p.excerpt,p.original_post,p.correction_url,p.resolution_proof)),
                 lower(m.filename))>0
  )` : "";
  const result = await c.query<RetentionReport>(`
    WITH boundary AS (SELECT now() - $1::int * interval '24 hours' AS cutoff),
    possible AS (
      SELECT m.bytes FROM media m, boundary b
      WHERE m.uploaded < b.cutoff AND m.station IS NULL AND m.crop_of IS NULL
        AND NOT EXISTS (SELECT FROM item_media WHERE media_id=m.id)
        AND NOT EXISTS (SELECT FROM media child WHERE child.crop_of=m.id)
        AND NOT EXISTS (SELECT FROM facebook_schedules WHERE m.id=ANY(images))
        AND NOT EXISTS (
          SELECT FROM station_log l
          WHERE concat_ws(' ',l.reference,l.source,l.notes,l.title) ~* ('image='||m.id||'([^0-9]|$)')
             OR strpos(lower(concat_ws(' ',l.reference,l.source,l.notes,l.title)),lower(m.filename))>0
        )
        AND NOT EXISTS (
          SELECT FROM items i
          WHERE concat_ws(' ',i.source,i.body,i.incoming,i.title) ~* ('image='||m.id||'([^0-9]|$)')
             OR strpos(lower(concat_ws(' ',i.source,i.body,i.incoming,i.title)),lower(m.filename))>0
        )
        ${protectProof}
    )
    SELECT cutoff,
      (SELECT count(*)::int FROM sessions WHERE expires < cutoff) AS sessions,
      (SELECT count(*)::int FROM invites WHERE expires < cutoff) AS invites,
      (SELECT count(*)::int FROM possible) AS images,
      (SELECT coalesce(sum(bytes),0)::text FROM possible) AS bytes,
      (SELECT count(*)::int FROM station_log) AS history,
      (SELECT count(*)::int FROM items WHERE state <> 'Shared') AS open,
      (SELECT count(*)::int FROM items i WHERE i.facebook_delivery='Unconfirmed'
        OR EXISTS (SELECT FROM facebook_schedules s WHERE s.item=i.id
                   AND s.status IN ('Scheduled','Unconfirmed'))) AS unresolved
    FROM boundary`, [days]);
  return result.rows[0];
}
