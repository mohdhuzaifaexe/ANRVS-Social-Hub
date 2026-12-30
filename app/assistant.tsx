"use client";
import { useMemo, useState } from "react";
import {
  ArrowUpRight,
  BookOpen,
  CircleAlert,
  MessageCircle,
  PenLine,
  Sparkles,
} from "lucide-react";
import { platforms, type Desk, type Draft, type Item } from "../lib/desk";
import {
  analyzeComment,
  makeCaption,
  recommendations,
  similarPost,
  sourceHint,
} from "../lib/assistant";
import { indiaDay, dayLabel } from "../lib/calendar";
import { CaptionHint } from "./versions";

export function DraftChecks({
  draft,
  desk,
  id,
  open,
}: {
  draft: Draft;
  desk: Desk;
  id?: number;
  open?: (i: Item) => void;
}) {
  const match = useMemo(
    () => similarPost(draft, desk.items, id),
    [draft, desk.items, id],
  );
  const hint = sourceHint(draft);
  if (!match && !hint) return null;
  return (
    <div className="advice">
      {hint && (
        <div>
          <CircleAlert />
          <span>{hint}</span>
        </div>
      )}
      {match && (
        <div>
          <BookOpen />
          <span>
            Similar {match.platform} post · {match.title} · {match.state} ·{" "}
            {dayLabel(indiaDay(Date.parse(match.updated)))}
            {open && (
              <button
                type="button"
                className="text"
                onClick={() => open(match)}
              >
                Open post <ArrowUpRight />
              </button>
            )}
          </span>
        </div>
      )}
    </div>
  );
}

export function ReplyHelp({
  draft,
  apply,
}: {
  draft: Draft;
  apply: (reply: string) => void;
}) {
  if (!draft.incoming.trim())
    return <small>Paste a comment to see a Hindi reply suggestion.</small>;
  const result = analyzeComment(draft.incoming);
  return (
    <div className="reply-help">
      <strong>Suggested reply</strong>
      <small>
        Likely tone · {result.tone} &nbsp; / &nbsp; {result.intent}
      </small>
      {result.multiple && (
        <small>
          Several questions may need a reply. Check each point before
          submitting.
        </small>
      )}
      {result.evidence && (
        <div className="advice">
          Check the original source. A comment alone cannot establish whether a
          claim is true or false.
        </div>
      )}
      {result.sensitive && (
        <div className="advice">
          Remove private details from the original comment before saving. This
          warning does not redact them.
        </div>
      )}
      <p lang="hi">{result.reply}</p>
      <button
        type="button"
        className="text"
        disabled={draft.body === result.reply}
        onClick={() => {
          if (
            !draft.body.trim() ||
            confirm("Replace your current reply with this suggestion?")
          )
            apply(result.reply);
        }}
      >
        <PenLine /> Use suggested reply
      </button>
    </div>
  );
}

export function Assistant({
  desk,
  now,
  compose,
  open,
  reply,
}: {
  desk: Desk;
  now: number;
  compose: (d: Draft) => void;
  open: (i: Item) => void;
  reply: (station: string, platform: string) => void;
}) {
  const [filter, setFilter] = useState("");
  const [selected, select] = useState("");
  const [platform, choose] = useState<string>("Facebook");
  const [tags, toggle] = useState(true);
  const day = indiaDay(now);
  const station = desk.directory.some((s) => s.station === filter)
    ? filter
    : "";
  const ideas = useMemo(
    () => recommendations(desk, day, station),
    [desk, day, station],
  );
  const active = ideas.find((i) => i.key === selected) ?? ideas[0];
  if (!active) return <p>Add a station to start.</p>;
  const { row, record } = active;
  const draft = makeCaption(active, platform, tags);
  const canWrite = desk.me.role !== "Viewer";
  return (
    <div className="assistant-grid">
      <section className="panel idea-list">
        <div className="idea-top">
          <h2>Today’s ideas</h2>
          <Sparkles />
        </div>
        <label>
          Station
          <select
            value={station}
            onChange={(e) => {
              setFilter(e.target.value);
              select("");
            }}
          >
            <option value="">All stations</option>
            {desk.directory.map((s) => (
              <option key={s.station} value={s.station}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <small>
          {station
            ? "Open records and passenger questions"
            : "One idea per station. Choose a station for more."}
        </small>
        <div className="idea-options">
          {ideas.map((p) => (
            <button
              key={p.key}
              aria-pressed={active.key === p.key}
              onClick={() => {
                select(p.key);
                if (window.matchMedia("(max-width: 760px)").matches)
                  document
                    .getElementById("idea-caption")
                    ?.scrollIntoView({ block: "start" });
              }}
            >
              <span>{p.row.name}</span>
              <b>{p.record?.title ?? p.prompt[0]}</b>
              <small>{p.reason}</small>
            </button>
          ))}
        </div>
      </section>
      <section id="idea-caption" className="panel idea-caption">
        <div className="idea-top">
          <strong>
            {row.name} · {row.code}
          </strong>
          <small>{dayLabel(day)} IST</small>
        </div>
        <h2>{draft.title}</h2>
        <small>
          {active.recent} {active.recent === 1 ? "post" : "posts"} updated in
          the last 7 days · {active.reason}
        </small>
        {record && (
          <div className="idea-record">
            <strong>
              {record.kind} · {record.status}
            </strong>
            {record.evidence !== "None" ? (
              <>
                <span>
                  {record.evidence}
                  {record.document_date
                    ? " · " + dayLabel(record.document_date)
                    : ""}
                </span>
                {record.source ? (
                  <a
                    href={record.source}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Open source <ArrowUpRight size={14} aria-hidden="true" />
                  </a>
                ) : (
                  <span>Reference only · check the document in Stations.</span>
                )}
                <small>
                  {record.evidence === "RTI reply"
                    ? "Check the reply date and scope. A proposal or survey alone does not confirm approval."
                    : "Check the issuing authority, route and effective date before describing a change."}
                </small>
              </>
            ) : (
              <small>
                No document attached. Keep this as a passenger question.
              </small>
            )}
            <small>
              Check that the suggested question fits the record before using it.
            </small>
          </div>
        )}
        <div
          className="idea-platforms"
          role="group"
          aria-label="Caption platform"
        >
          {platforms.map((p) => (
            <button
              key={p}
              aria-pressed={platform === p}
              onClick={() => choose(p)}
            >
              {p}
            </button>
          ))}
        </div>
        <div className="suggestion" lang="hi" dir="auto">
          {draft.body}
        </div>
        <div className="idea-top">
          <label>
            <input
              type="checkbox"
              checked={tags}
              onChange={(e) => toggle(e.target.checked)}
            />{" "}
            Include hashtags
          </label>
          <CaptionHint platform={platform} body={draft.body} photos={0} />
        </div>
        <DraftChecks desk={desk} draft={draft} open={open} />
        {canWrite && (
          <div className="row">
            <button className="primary" onClick={() => compose(draft)}>
              <PenLine /> Use caption
            </button>
            <button onClick={() => reply(row.station, platform)}>
              <MessageCircle /> Draft reply
            </button>
          </div>
        )}
        <small>
          Local templates use your station records and post history. Review the
          wording and check sources before sharing.
        </small>
      </section>
    </div>
  );
}
