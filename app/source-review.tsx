import { useState } from "react";
import type { Desk, Draft, Entry, Item } from "../lib/desk";
import { independentlyReviewed, latestRecords } from "../lib/evidence";
import { sourceQueue, type SourceRef } from "../lib/source-review";
import { usePager } from "./pager";

const key = (ref: SourceRef) => ref.topic + ":" + ref.revision;
const caption = (r: Entry) => r.title + " · v" + r.revision + " · " + (r.document_date || r.kind);
type Save = (data: Record<string, unknown>) => void;

export function SourcePicker({ desk, draft, patch }: {
  desk: Desk; draft: Draft; patch: (d: Partial<Draft>) => void;
}) {
  const list = latestRecords(desk.log).filter(r => r.station === draft.station);
  const value = draft.sourceRef ? key(draft.sourceRef) : "";
  if (!list.length && !value) return null;
  return <label>Station record
    <select value={value} onChange={event => {
      const row = list.find(r => key(r) === event.target.value);
      if (draft.source && row && draft.source !== row.source &&
        !confirm("Replace the current source link with the selected record’s link?")) return;
      patch(row ? { sourceRef: { topic: row.topic, revision: row.revision }, source: row.source }
        : { sourceRef: null });
    }}>
      <option value="">No linked record</option>
      {value && !list.some(r => key(r) === value) && <option disabled value={value}>Earlier revision · check the latest record</option>}
      {list.map(r => <option value={key(r)} key={r.topic}>{caption(r)}</option>)}
    </select>
    <small>A newer revision will flag a shared item for review. A link alone does not verify a claim.</small>
  </label>;
}

function Evidence({ record, label }: { record: Entry; label: string }) {
  return <div>
    <strong>{label} · v{record.revision}</strong>
    <div>{record.title} · {record.status}</div>
    <small>{record.proof?.claim_type || "Claim unspecified"} · {record.evidence} · {record.document_date || "Undated"}</small>
    {record.proof?.issuer && <div>{record.proof.issuer} · {record.proof.page_ref}</div>}
    {record.proof?.excerpt && <p dir="auto">{record.proof.excerpt}</p>}
    {record.reference && <div>Reference · {record.reference}</div>}
    {record.source && <a href={record.source} target="_blank" rel="noreferrer">{record.source}</a>}
  </div>;
}

export function SourceWork({ tasks, desk, open, record, save, busy }: {
  tasks: ReturnType<typeof sourceQueue>; desk: Desk; open: (item: Item) => void;
  record: (e: Entry) => void; save: Save; busy: boolean;
}) {
  const page = usePager()(tasks, [desk.me.id], 6, "Source review");
  const manager = ["Reviewer","Admin"].includes(desk.me.role);
  if (!desk.sourceReady) return <p>Run local database setup to enable source reviews.</p>;
  return <details className="ed-box">
    <summary>Source changes · {tasks.length}</summary>
    {!tasks.length && <p>No newer revisions for linked shared posts or replies.</p>}
    {page.rows.map(({ item, before, current }) => {
      function decide(decision: "Correct" | "Keep") {
        if (!confirm(decision === "Correct"
          ? "Create a separate correction draft? The shared item stays unchanged."
          : "Record that you checked this revision and no correction is needed?")) return;
        save({ action: "decideSource", decision, confirm: true, id: item.id, revision: item.revision,
          ref: { topic: current.topic, revision: current.revision } });
      }
      return <article key={item.id} className="sr-task">
        <strong>{item.platform} · {item.kind} #{item.id} · {item.title}</strong>
        <p dir="auto">{item.body}</p>
        <div className="sr-compare">
          <Evidence record={before} label="Original source" />
          <Evidence record={current} label="Current source" />
        </div>
        {current.proof?.claim_type === "Survey" &&
          <p>A survey cannot establish project approval or a passenger service date.</p>}
        <small>{independentlyReviewed(current) ? "Current revision independently reviewed" :
          "Complete the document details and obtain a new independent review in Stations first."}</small>
        <div className="ed-row">
          <button onClick={() => open(item)}>Open original</button>
          <button onClick={() => record(current)}>Check record</button>
          {manager && independentlyReviewed(current) && <>
            <button disabled={busy} onClick={() => decide("Keep")}>No correction needed</button>
            <button disabled={busy} className="primary" onClick={() => decide("Correct")}>Draft correction</button>
          </>}
        </div>
      </article>;
    })}
    {page.controls}
  </details>;
}

export function SourceHistory({ desk, item, save, busy, open }: {
  desk: Desk; item: Item; save: Save; busy: boolean; open: (item: Item) => void;
}) {
  const [choice, select] = useState("");
  const rows = desk.log.filter(r => r.station === item.station);
  const ref = item.sourceRef;
  if (!ref) {
    if (item.state !== "Shared" || !["Admin","Reviewer"].includes(desk.me.role) || item.comment_blocked) return null;
    const eligible = rows.filter(r => !item.source || r.source === item.source);
    const chosen = eligible.find(r => key(r) === choice);
    if (!eligible.length) return null;
    return <details className="ed-box">
      <summary>Link original station record</summary>
      <select aria-label="Historical revision" value={choice} onChange={e => select(e.target.value)}>
        <option value="">Select the revision originally used</option>
        {eligible.map(r => <option key={key(r)} value={key(r)}>{caption(r)}</option>)}
      </select>
      {chosen && <Evidence record={chosen} label="Selected source" />}
      <button disabled={!chosen || busy} onClick={() => {
        if (chosen && confirm("Confirm the original source revision? This local link is permanent. The public post stays unchanged."))
          save({ action: "decideSource", decision: "Link", confirm: true, id: item.id,
            revision: item.revision, ref: { topic: chosen.topic, revision: chosen.revision } });
      }}>Link revision</button>
    </details>;
  }
  const current = latestRecords(rows).find(r => r.topic === ref.topic);
  const original = rows.find(r => key(r) === key(ref));
  const parent = desk.sourceDecisions?.find(d => d.correction === item.id);
  const prior = desk.items.find(i => i.id === parent?.item);
  return <div className="ed-box">
    <strong>Linked record · {original ? caption(original) : "Unavailable"}</strong>
    {current && current.revision > ref.revision && <p>Newer source · v{current.revision}. {
      item.state === "Shared" ? "Check source decisions below or open Review queue." :
      "Verify the latest revision before using this text."
    }</p>}
    {prior && <div className="ed-row"><button onClick={() => open(prior)}>Original #{prior.id}</button>
      <small>After approval, record the public correction using Record shared link.</small></div>}
    {desk.sourceDecisions?.filter(d => d.item === item.id).map(d => {
      const correction = desk.items.find(i => i.id === d.correction);
      return <div key={d.revision} className="ed-row">
        <small>v{d.revision} · {desk.members.find(m => m.id === d.actor)?.name}</small>
        {correction ? <>
          <button onClick={() => open(correction)}>Correction #{correction.id} · {correction.state}</button>
          {correction.state === "Shared" && correction.permalink &&
            <a href={correction.permalink} target="_blank" rel="noreferrer">Public correction ↗</a>}
        </> : <small>No correction needed</small>}
      </div>;
    })}
  </div>;
}
