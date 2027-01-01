import { useState } from "react";
import type { Campaign, Desk, Item, ReplyTemplate } from "../lib/desk";
import { eligible, reviewerLabel, replaceReplyText } from "../lib/editorial";
import { latestRecords } from "../lib/evidence";

export function SetupNotice() {
  return <p>Run local database setup to enable campaign links, reviewer assignments and Hindi templates.</p>;
}

export function CampaignFields({ desk, campaign }: { desk: Desk; campaign?: Campaign }) {
  const [stations, setStations] = useState(campaign?.stations ?? []);
  const [topics, setTopics] = useState(campaign?.topics ?? []);
  if (!desk.editorialReady) return <SetupNotice />;
  const records = latestRecords(desk.log);
  const names = new Map(desk.directory.map(s => [s.station, s.name]));
  return <fieldset className="ed-box">
    <legend>Stations and records</legend>
    <small>Choosing a record includes its station. Remove the record first to clear that station.</small>
    <div className="ed-options">
      {desk.directory.map(s => <label key={s.station}>
        <input name="stations" type="checkbox" value={s.station}
          checked={stations.includes(s.station)}
          onChange={e => {
            if (!e.target.checked && records.some(r => r.station === s.station && topics.includes(r.topic))) return;
            setStations(e.target.checked ? [...stations, s.station] : stations.filter(k => k !== s.station));
          }} />
        {s.name} · {s.code}
      </label>)}
    </div>
    {!!records.length && <><strong>Station records</strong>
      <div className="ed-options">
        {records.map(r => <label key={r.topic}>
          <input name="topics" type="checkbox" value={r.topic} checked={topics.includes(r.topic)}
            onChange={e => {
              setTopics(e.target.checked ? [...topics, r.topic] : topics.filter(k => k !== r.topic));
              if (e.target.checked && !stations.includes(r.station)) setStations([...stations, r.station]);
            }} />
          {names.get(r.station)} · {r.kind} · {r.title}
        </label>)}
      </div></>}
    {topics.some(k => !records.some(r => r.topic === k)) &&
      <small>Unavailable records will be unlinked on save. Record history stays unchanged.</small>}
  </fieldset>;
}
export function CampaignSummary({ desk, campaign }: { desk: Desk; campaign: Campaign }) {
  if (!campaign.stations?.length) return null;
  const records = latestRecords(desk.log).filter(r => campaign.topics?.includes(r.topic));
  return <div className="ed-summary">
    <strong>{desk.directory.filter(s => campaign.stations?.includes(s.station)).map(s => s.name).join(" · ")}</strong>
    {records.map(r => <small key={r.topic}>{r.kind} · {r.title} · {r.status}</small>)}
  </div>;
}
export function ReviewerField({ desk, item, busy, save }: {
  desk: Desk; item: Item; busy: boolean; save: (id: number | null) => void;
}) {
  const options = desk.members.filter(m => eligible(m, item));
  const [choice, choose] = useState(item.reviewer_id ?? 0);
  return <div className="ed-box">
    <strong>Reviewer · {reviewerLabel(desk, item)}</strong>
    <div className="ed-row">
      <select value={choice} aria-label="Choose reviewer" onChange={e => choose(Number(e.target.value))}>
        <option value={0}>Unassigned</option>
        {choice > 0 && !options.some(m => m.id === choice) && <option disabled value={choice}>Unavailable</option>}
        {options.map(m => <option key={m.id} value={m.id}>{m.name} · {m.role}</option>)}
      </select>
      <button type="button" disabled={busy || choice === (item.reviewer_id ?? 0)}
        onClick={() => save(choice || null)}>Save reviewer</button>
    </div>
    <small>Only the assigned reviewer can decide. The calendar assignee stays the same.</small>
  </div>;
}
function TemplateSelect({ templates, id, choose, empty }: {
  templates: ReplyTemplate[]; id: number; choose: (id: number) => void; empty: string;
}) {
  return <select aria-label="Reply template" value={id} onChange={e => choose(Number(e.target.value))}>
    <option value={0}>{empty}</option>
    {templates.map(t => <option key={t.id} value={t.id}>{t.topic} · {t.body.slice(0, 48)}</option>)}
  </select>;
}
export function Templates({ templates, busy, save }: {
  templates: ReplyTemplate[]; busy: boolean; save: (data: Record<string, unknown>) => void;
}) {
  const [id, choose] = useState(0);
  const selected = templates.find(t => t.id === id);
  return <details className="ed-box">
    <summary>Hindi reply templates · {templates.length}</summary>
    <p>Keep replies general. Leave out names, contact details and booking numbers.</p>
    <TemplateSelect templates={templates} id={id} choose={choose} empty="New template" />
    <form key={id + "-" + (selected?.revision ?? templates.length)} onSubmit={e => {
      e.preventDefault();
      save({ action: "saveTemplate", id: selected?.id, revision: selected?.revision,
        ...Object.fromEntries(new FormData(e.currentTarget)) });
    }}>
      <label>Topic<input name="topic" maxLength={80} required defaultValue={selected?.topic} /></label>
      <label>Hindi reply<textarea name="body" lang="hi" rows={3} maxLength={1500} required defaultValue={selected?.body} /></label>
      <button className="primary" disabled={busy}>Save template</button>
    </form>
  </details>;
}
export function TemplatePicker({ templates, current, apply }: {
  templates: ReplyTemplate[]; current: string; apply: (text: string) => void;
}) {
  const [id, choose] = useState(0);
  const selected = templates.find(t => t.id === id);
  if (!templates.length) return null;
  return <div className="ed-box">
    <strong>Team templates</strong>
    <TemplateSelect templates={templates} id={id} choose={choose} empty="Choose by topic" />
    {selected && <><p lang="hi">{selected.body}</p>
      <button type="button" disabled={current === selected.body} onClick={() => {
        const body = replaceReplyText(current, selected.body, () => confirm("Replace your current reply text with this template?"));
        if (current !== body) apply(body);
      }}>Use template</button></>}
    <small>Check the original comment and post before using a reply. Applies only to this draft.</small>
  </div>;
}
