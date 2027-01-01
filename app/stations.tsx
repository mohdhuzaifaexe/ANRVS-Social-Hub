"use client";
import { ProofEditor, ProofDetails, readProof } from "./station-proof";
import { TrackerImport } from "./tracker-import";
import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  CalendarClock,
  ChevronRight,
  FileText,
  Lightbulb,
  Pencil,
  Plus,
  Search,
  TrainFront,
  Trash2,
  X,
} from "lucide-react";
import {
  evidenceTypes,
  isBuiltInStation,
  idea,
  kinds,
  promptFor,
  stages,
  topicDraft,
  type Desk,
  type Draft,
  type Entry,
  type Item,
  type Station,
} from "../lib/desk";

import { dayLabel, plusDays } from "../lib/calendar";
import { evidenceState } from "../lib/reply-guide";
import {
  followLabel,
  followUps,
  isClosed,
  latestRecords,
  readyForReview,
  independentlyReviewed,
} from "../lib/evidence";

type Props = {
  today: string;
  showDue: boolean;
  showImport: boolean;
  initialRecord?: { station: string; topic?: string };
  desk: Desk;
  busy: boolean;
  save: (data?: Record<string, unknown>) => Promise<string | undefined>;
  clearError: () => void;
  error: string;
  compose: (draft: Draft) => void;
  select: (item: Item) => void;
};
type Editor =
  { type: "station"; row?: Station } | { type: "topic"; row?: Entry };
const stamp = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
function Details({ entry: e, today }: { entry: Entry; today?: string }) {
  return (
    <>
      {e.tracker && (
        <details className="tracker-meta">
          <summary>{e.tracker.system} · {e.tracker.id} · {e.tracker.operation}</summary>
          <small>Batch {e.tracker.batch} · {e.tracker.code} · Source updated {e.tracker.updated}</small>
          <small>Unchecked reference · {e.tracker.date || "Undated"} · {e.tracker.url || "No link"}</small>
          <small>Verify the original and choose a document type in Update before using this as evidence.</small>
        </details>
      )}
      {e.notes && <p className="notes">{e.notes}</p>}
      {e.evidence !== "None" && (
        <div className="document">
          <FileText size={16} />
          <span>
            {e.evidence} · {e.document_date}
            {e.reference && " · " + e.reference}
          </span>
          {e.source && (
            <a href={e.source} target="_blank" rel="noopener noreferrer">
              Open document
            </a>
          )}
        </div>
      )}
      {e.follow_up && (
        <strong className="st-reminder">
          <CalendarClock size={16} />
          {today ? followLabel(e.follow_up, today) : "Previous reminder"} ·{" "}
          {dayLabel(e.follow_up)} IST
        </strong>
      )}
      {today && e.evidence !== "None" && (
        <small
          className={
            evidenceState(e, today) === "Document checked" ? "" : "fb-warning"
          }
        >
          {evidenceState(e, today)}
          {e.source_checked && " · Checked by " + e.editor}
        </small>
      )}
      {!today && e.source_checked && (
        <small>Document checked by {e.editor} on this revision</small>
      )}
      <small>
        {e.editor} · {stamp(e.updated)} IST · v{e.revision}
      </small>
    </>
  );
}
export function Stations({
  desk,
  today,
  showDue,
  showImport,
  initialRecord,
  busy,
  save,
  clearError,
  error,
  compose,
  select,
}: Props) {
  const { me, directory, log, items } = desk;
  const admin = me.role === "Admin",
    write = me.role !== "Viewer";
  const [board, setBoard] = useState(showDue);
  const [scope, setScope] = useState(showDue ? "Due now" : "All records");
  const [lookup, setLookup] = useState("");
  const [focus, setFocus] = useState(initialRecord?.topic ?? "");
  const [status, setStatus] = useState("");
  const [follow, setFollow] = useState("");
  const [checked, setChecked] = useState(false);
  const [key, setKey] = useState(initialRecord?.station ?? directory[0].station);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("All");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [kind, setKind] = useState<Entry["kind"]>("Issue");
  const [evidence, setEvidence] = useState<Entry["evidence"]>("None");
  const dialog = useRef<HTMLDialogElement>(null);
  const detail = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!initialRecord) return;
    const node = initialRecord.topic
      ? document.getElementById("st-" + initialRecord.topic) : detail.current;
    node?.focus({ preventScroll: true });
    node?.scrollIntoView({ block: "center" });
  }, [initialRecord]);
  const index = Math.max(
    0,
    directory.findIndex((s) => s.station === key),
  );
  const current = directory[index];
  const matching = directory.filter((s) =>
    [s.name, s.hindi, s.code]
      .join(" ")
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  const history = items.filter((i) => i.station === current.station);
  const groups = new Map<string, Entry[]>();
  for (const e of log) {
    if (e.station !== current.station) continue;
    if (!groups.has(e.topic)) groups.set(e.topic, []);
    groups.get(e.topic)!.push(e);
  }
  const records = Array.from(groups.values()).map((rows) =>
    rows.sort((a, b) => b.revision - a.revision),
  );
  const filtered = records.filter(
    ([e]) =>
      filter === "All" ||
      e.kind === filter ||
      (filter === "Sources" && e.evidence !== "None"),
  );
  const tasks = followUps(log);
  const latest = latestRecords(log);
  const due = tasks.filter((e) => e.follow_up <= today);
  const scopes: Record<string, Entry[]> = {
    "All records": latest,
    "Due now": due,
    "Next 7 days": tasks.filter(
      (e) => e.follow_up > today && e.follow_up <= plusDays(today, 7),
    ),
    "All reminders": tasks,
    "No reminder": latest.filter((e) => !isClosed(e.status) && !e.follow_up),
    "Awaiting review": latest.filter(e => readyForReview(e) && !independentlyReviewed(e)),
    Sources: latest.filter((e) => e.evidence !== "None"),
    "Check source": latest.filter(
      (e) => evidenceState(e, today) !== "Document checked",
    ),
  };
  const stations = new Map(directory.map((s) => [s.station, s]));
  const matches = scopes[scope].filter((e) => {
    const s = stations.get(e.station);
    return [
      s?.name,
      s?.hindi,
      s?.code,
      e.title,
      e.reference,
      e.evidence,
      e.status,
    ]
      .join(" ")
      .normalize("NFC")
      .toLowerCase()
      .includes(lookup.trim().normalize("NFC").toLowerCase());
  });
  function openRecord(e: Entry) {
    setSearch("");
    setKey(e.station);
    setFilter("All");
    setFocus(e.topic);
    setBoard(false);
    requestAnimationFrame(() =>
      document.getElementById("st-" + e.topic)?.focus(),
    );
  }
  const station = editor?.type === "station" ? editor.row : undefined;
  const entry = editor?.type === "topic" ? editor.row : undefined;
  const deleteBlock =
    station && isBuiltInStation(station.station)
      ? "Built-in stations cannot be deleted."
      : history.length ||
          records.length ||
          desk.mediaStats.stations.includes(current.station)
        ? "This station has linked posts, replies, records or images and cannot be deleted."
        : "";
  async function removeStation() {
    if (!admin || !station || busy || deleteBlock) return;
    if (
      !window.confirm(
        "Permanently delete " +
          station.name +
          " (" +
          station.code +
          ") from the team directory? This cannot be undone.",
      )
    )
      return;
    const result = await save({
      action: "deleteStation",
      station: station.station,
      revision: station.revision,
    });
    if (result) {
      dialog.current?.close();
      setSearch("");
      choose(result);
    }
  }
  function show(mode: Editor) {
    clearError();
    setEditor(mode);
    if (mode.type === "topic") {
      const initial =
        mode.row?.kind ?? kinds.find((k) => k === filter) ?? "Issue";
      setKind(initial);
      setStatus(mode.row?.status ?? stages[initial][0]);
      setFollow(mode.row?.follow_up ?? "");
      setChecked(false);
      setEvidence(mode.row?.evidence ?? "None");
    }
    // Mount the form before opening so the browser can focus its first control.
    requestAnimationFrame(() => dialog.current?.showModal());
  }
  function choose(s: string) {
    setKey(s);
    setFocus("");
    setFilter("All");
    if (window.matchMedia("(max-width: 760px)").matches)
      requestAnimationFrame(() =>
        detail.current?.scrollIntoView({ block: "start" }),
      );
  }
  async function submit(form: HTMLFormElement) {
    if (!editor || busy) return;
    const fields = Object.fromEntries(new FormData(form));
    const proof = editor.type === "topic" && desk.proofReady ? readProof(fields) : undefined;
    const result = await save(
      editor.type === "station"
        ? {
            ...fields,
            action: station ? "editStation" : "addStation",
            station: station?.station,
            revision: station?.revision,
          }
        : {
            ...fields,
            proof,
            action: entry ? "editTopic" : "addTopic",
            station: current.station,
            topic: entry?.topic,
            revision: entry?.revision,
            kind,
            evidence,
            follow_up: isClosed(status) ? null : follow || null,
            source_checked: evidence !== "None" && checked,
            document_date: fields.document_date || null,
            reference: fields.reference || "",
            source: fields.source || "",
          },
    );
    if (result) {
      dialog.current?.close();
      setSearch("");
      choose(result);
    }
  }
  const [title, caption] = promptFor(current);
  const heading =
    editor?.type === "station"
      ? station
        ? "Edit station"
        : "Add station"
      : entry
        ? "Update record"
        : "Add record";
  return (
    <div className="stations">
      <section className="panel st-board" aria-label="Evidence and follow-ups">
        <div className="station-row">
          <div>
            <h2>Evidence &amp; follow-ups</h2>
            <small>
              All stations · {due.length} due now ·{" "}
              {scopes["Next 7 days"].length} in the next 7 days ·{" "}
              {scopes.Sources.length} with documents
            </small>
          </div>
          <button aria-expanded={board} onClick={() => setBoard(!board)}>
            <CalendarClock size={17} />{" "}
            {board ? "Close list" : "Browse records"}
          </button>
        </div>
        {board && (
          <>
            <div className="st-tabs">
              {Object.entries(scopes).map(([label, list]) => (
                <button
                  key={label}
                  aria-pressed={label === scope}
                  onClick={() => setScope(label)}
                >
                  {label} {list.length}
                </button>
              ))}
            </div>
            <input
              type="search"
              aria-label="Search station records"
              placeholder="Station, record title, status or document number"
              value={lookup}
              onChange={(e) => setLookup(e.target.value)}
            />
            <small>
              {matches.length} results · Latest revision per record · Reminders
              use IST and never publish posts.
            </small>
            <div className="st-results">
              {matches.map((e) => (
                <button key={e.topic} onClick={() => openRecord(e)}>
                  <span>
                    <strong>
                      {stations.get(e.station)?.name} · {e.title}
                    </strong>
                    <small>
                      {e.kind} · {e.status} ·{" "}
                      {e.evidence !== "None" && e.evidence + " · "}
                      {evidenceState(e, today)}
                    </small>
                  </span>
                  <span className="st-reminder">
                    {e.follow_up && !isClosed(e.status)
                      ? followLabel(e.follow_up, today) +
                        " · " +
                        dayLabel(e.follow_up)
                      : "Open record"}{" "}
                    <ChevronRight size={16} />
                  </span>
                </button>
              ))}
              {!matches.length && (
                <p>
                  No matching records. Use Add record below or try another
                  filter.
                </p>
              )}
            </div>
          </>
        )}
      </section>
      {admin && (
        <TrackerImport initialOpen={showImport} busy={busy} code={directory.find(s => s.station === "Tanda")?.code ?? current.code}
          refresh={() => save()} />
      )}
      <section className="panel directory">
        <div className="station-row">
          <h2>
            Directory <small>{directory.length} stations</small>
          </h2>
          {admin && (
            <button className="text" onClick={() => show({ type: "station" })}>
              <Plus />
              Add station
            </button>
          )}
        </div>
        <label className="search">
          <Search />
          <input
            type="search"
            aria-label="Find station"
            placeholder="Name or station code"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <div className="places">
          {matching.map((s) => (
            <button
              key={s.station}
              aria-pressed={s.station === current.station}
              onClick={() => choose(s.station)}
            >
              <b>{s.code}</b>
              <span>
                {s.name}
                <small lang="hi">{s.hindi}</small>
              </span>
              <ChevronRight />
            </button>
          ))}
          {!matching.length && <p>No matching stations.</p>}
        </div>
      </section>
      <section
        className="station-detail"
        ref={detail}
        tabIndex={-1}
        aria-label="Station details"
      >
        <div className="panel st-summary">
          <div className="station-row">
            <div className="station-heading">
              <TrainFront />
              <div>
                <small>{current.code}</small>
                <h2>{current.name}</h2>
                <p lang="hi">{current.hindi}</p>
              </div>
            </div>
            {admin && (
              <button onClick={() => show({ type: "station", row: current })}>
                <Pencil />
                Edit station
              </button>
            )}
          </div>
          <div className="idea-card">
            <div>
              <strong>
                <Lightbulb size={17} />
                {title}
              </strong>
              <p lang="hi">{caption}</p>
            </div>
            {write && (
              <button
                className="text"
                onClick={() => compose(idea(index, "Facebook", directory))}
              >
                Use idea <ArrowUpRight />
              </button>
            )}
          </div>
        </div>
        <div className="panel tracker">
          <div className="station-row">
            <h2>Station records</h2>
            {write && (
              <button
                className="primary"
                onClick={() => show({ type: "topic" })}
              >
                <Plus />
                Add record
              </button>
            )}
          </div>
          <div className="st-tabs">
            {["All", ...kinds, "Sources"].map((tab) => (
              <button
                key={tab}
                aria-pressed={filter === tab}
                onClick={() => setFilter(tab)}
              >
                {kinds.some((k) => tab === k) ? tab + "s" : tab}{" "}
                {tab === "All"
                  ? records.length
                  : records.filter(([e]) =>
                      tab === "Sources"
                        ? e.evidence !== "None"
                        : e.kind === tab,
                    ).length}
              </button>
            ))}
          </div>
          {filtered.map(([e, ...prior]) => (
            <article
              key={e.topic}
              tabIndex={-1}
              id={"st-" + e.topic}
              data-selected={focus === e.topic}
            >
              <div className="station-row">
                <strong>
                  {e.kind} · {e.title}
                </strong>
                <b className="stage">{e.status}</b>
              </div>
              <Details entry={e} today={today} />
              <ProofDetails desk={desk} e={e} busy={busy} review={() => void save({
                action: "reviewSource", topic: e.topic, station: e.station,
                revision: e.revision, confirm: true,
              })} />
              {!!prior.length && (
                <details>
                  <summary>Previous updates ({prior.length})</summary>
                  {prior.map((v) => (
                    <div key={v.revision}>
                      <strong>
                        {v.title} · {v.status}
                      </strong>
                      <Details entry={v} />
                      <ProofDetails desk={desk} e={v} />
                    </div>
                  ))}
                </details>
              )}
              {write && (
                <div className="st-buttons">
                  <button
                    className="text"
                    onClick={() => compose({ ...topicDraft(current, e),
                      sourceRef: desk.sourceReady ? { topic: e.topic, revision: e.revision } : undefined })}
                  >
                    Draft post <ArrowUpRight />
                  </button>
                  {(me.role !== "Creator" || me.id === e.author) && (
                    <button onClick={() => show({ type: "topic", row: e })}>
                      <Pencil />
                      Update
                    </button>
                  )}
                </div>
              )}
            </article>
          ))}
          {!filtered.length && (
            <p className="st-empty">
              {filter === "Sources"
                ? "No current records with an RTI reply or official notice."
                : records.length
                  ? "No records in this category."
                  : "No records yet. Track passenger issues, demands and development projects here."}
            </p>
          )}
        </div>
        <div className="panel">
          <h2>Posts &amp; replies · {history.length}</h2>
          {history.map((i) => (
            <button key={i.id} className="line" onClick={() => select(i)}>
              <span className="subject">
                {i.title}
                <small>
                  {i.kind} · {i.platform} · {i.state} · {stamp(i.updated)}
                </small>
              </span>
              <ChevronRight />
            </button>
          ))}
          {!history.length && (
            <p className="st-empty">
              Saved posts and replies for {current.name} will appear here.
            </p>
          )}
        </div>
      </section>
      <dialog
        className="station-form"
        aria-label={heading}
        ref={dialog}
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
        onClose={() => {
          setEditor(null);
          clearError();
        }}
      >
        {editor && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit(e.currentTarget);
            }}
          >
            <div className="station-row">
              <h2>{heading}</h2>
              <button
                type="button"
                aria-label="Cancel"
                disabled={busy}
                onClick={() => dialog.current?.close()}
              >
                <X />
              </button>
            </div>
            {editor.type === "station" ? (
              <>
                <label>
                  English name
                  <input
                    required
                    maxLength={80}
                    name="name"
                    defaultValue={station?.name}
                  />
                </label>
                <label>
                  Hindi name
                  <input
                    required
                    maxLength={80}
                    name="hindi"
                    lang="hi"
                    defaultValue={station?.hindi}
                  />
                </label>
                <label>
                  Station code
                  <input
                    required
                    pattern="[a-zA-Z][a-zA-Z0-9]{0,7}"
                    maxLength={8}
                    name="code"
                    defaultValue={station?.code}
                  />
                </label>
                <p>
                  {station
                    ? "Renaming keeps existing records and posts linked. Saved captions stay unchanged."
                    : "New stations become available to the whole team."}
                </p>
              </>
            ) : (
              <>
                <p>
                  {current.name} · {current.code}
                </p>
                <div className="pair">
                  <label>
                    Record type
                    <select
                      disabled={!!entry}
                      value={kind}
                      onChange={(e) => {
                        const value = e.target.value as Entry["kind"];
                        setKind(value);
                        setStatus(stages[value][0]);
                        setChecked(false);
                      }}
                    >
                      {kinds.map((k) => (
                        <option key={k}>{k}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Status
                    <select
                      key={kind}
                      name="status"
                      value={status}
                      onChange={(e) => {
                        setStatus(e.target.value);
                        setChecked(false);
                      }}
                    >
                      {stages[kind].map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </label>
                </div>
                {isClosed(status) ? (
                  <small>
                    This status clears the follow-up reminder when you save.
                  </small>
                ) : (
                  <div className="st-plan">
                    <label>
                      Follow-up date (IST)
                      <input
                        type="date"
                        min="2000-01-01"
                        max="2099-12-31"
                        value={follow}
                        onChange={(e) => setFollow(e.target.value)}
                      />
                    </label>
                    <div className="station-row">
                      {[0, 7, 30].map((n) => (
                        <button
                          type="button"
                          key={n}
                          onClick={() => setFollow(plusDays(today, n))}
                        >
                          {n ? "In " + n + " days" : "Today"}
                        </button>
                      ))}
                      <button
                        type="button"
                        disabled={!follow}
                        onClick={() => setFollow("")}
                      >
                        Clear date
                      </button>
                    </div>
                    <small>
                      Optional team reminder in Notifications. Nothing will be
                      posted.
                    </small>
                  </div>
                )}
                <label>
                  Title
                  <input
                    name="title"
                    required
                    maxLength={140}
                    onChange={() => setChecked(false)}
                    defaultValue={entry?.title}
                  />
                </label>
                <label>
                  Team notes
                  <textarea
                    rows={3}
                    name="notes"
                    maxLength={3000}
                    defaultValue={entry?.notes}
                  />
                </label>
                <label>
                  Source type
                  <select
                    value={evidence}
                    onChange={(e) => {
                      setChecked(false);
                      setEvidence(e.target.value as Entry["evidence"]);
                    }}
                  >
                    {evidenceTypes.map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </label>
                <ProofEditor desk={desk} entry={entry} kind={kind} status={status}
                  document={evidence !== "None"} reset={() => setChecked(false)} />
                {kind === "Project" && (
                  <small>
                    Beyond Proposed, add a dated document. Check its contents
                    before changing the status.
                  </small>
                )}
                {evidence !== "None" && (
                  <>
                    <div className="pair">
                      <label>
                        Document date
                        <input
                          required
                          type="date"
                          name="document_date"
                          onChange={() => setChecked(false)}
                          defaultValue={entry?.document_date ?? ""}
                        />
                      </label>
                      <label>
                        Reference number
                        <input
                          name="reference"
                          onChange={() => setChecked(false)}
                          maxLength={180}
                          defaultValue={entry?.reference}
                        />
                      </label>
                    </div>
                    <label>
                      Public HTTPS link
                      <input
                        name="source"
                        onChange={() => setChecked(false)}
                        type="url"
                        placeholder="https://"
                        maxLength={1200}
                        defaultValue={entry?.source}
                      />
                    </label>
                    <small>
                      Include a link or reference number. Only share public,
                      redacted documents. The link is copied into the draft
                      source field.
                    </small>
                    <label className="st-check">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => setChecked(e.target.checked)}
                      />
                      I checked the original document, date and subject for this
                      revision.
                    </label>
                    <small>
                      Leave unchecked if unsure. A document check alone does not
                      confirm an approval or service date.
                    </small>
                  </>
                )}
              </>
            )}
            {error && <p role="alert">{error}</p>}
            <button className="primary" disabled={busy}>
              {busy
                ? "Saving…"
                : editor.type === "station"
                  ? "Save station"
                  : "Save record"}
            </button>
            {admin && station && (
              <div className="station-removal">
                <small id="delete-station-hint">
                  {deleteBlock ||
                    "Permanently removes this station for the whole team."}
                </small>
                <button
                  type="button"
                  disabled={busy || !!deleteBlock}
                  aria-describedby="delete-station-hint"
                  onClick={removeStation}
                >
                  <Trash2 /> Delete station
                </button>
              </div>
            )}
          </form>
        )}
      </dialog>
    </div>
  );
}
