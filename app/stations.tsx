"use client";
import { useRef, useState } from "react";
import {
  ArrowUpRight,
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

type Props = {
  desk: Desk;
  busy: boolean;
  save: (data: Record<string, unknown>) => Promise<string | undefined>;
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
function Details({ entry: e }: { entry: Entry }) {
  return (
    <>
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
      <small>
        {e.editor} · {stamp(e.updated)} IST · v{e.revision}
      </small>
    </>
  );
}
export function Stations({
  desk,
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
  const [key, setKey] = useState(directory[0].station);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("All");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [kind, setKind] = useState<Entry["kind"]>("Issue");
  const [evidence, setEvidence] = useState<Entry["evidence"]>("None");
  const dialog = useRef<HTMLDialogElement>(null);
  const detail = useRef<HTMLElement>(null);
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
  const station = editor?.type === "station" ? editor.row : undefined;
  const entry = editor?.type === "topic" ? editor.row : undefined;
  const deleteBlock =
    station && isBuiltInStation(station.station)
      ? "Built-in stations cannot be deleted."
      : history.length ||
          records.length ||
          desk.media.some((m) => m.station === current.station)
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
      setKind(mode.row?.kind ?? kinds.find((k) => k === filter) ?? "Issue");
      setEvidence(mode.row?.evidence ?? "None");
    }
    // Mount the form before opening so the browser can focus its first control.
    requestAnimationFrame(() => dialog.current?.showModal());
  }
  function choose(s: string) {
    setKey(s);
    setFilter("All");
    if (window.matchMedia("(max-width: 760px)").matches)
      requestAnimationFrame(() =>
        detail.current?.scrollIntoView({ block: "start" }),
      );
  }
  async function submit(form: HTMLFormElement) {
    if (!editor || busy) return;
    const fields = Object.fromEntries(new FormData(form));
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
            action: entry ? "editTopic" : "addTopic",
            station: current.station,
            topic: entry?.topic,
            revision: entry?.revision,
            kind,
            evidence,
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
      <section className="panel directory">
        <div className="st-row">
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
        aria-label="Station details"
      >
        <div className="panel st-summary">
          <div className="st-row">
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
          <div className="st-row">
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
            <article key={e.topic}>
              <div className="st-row">
                <strong>
                  {e.kind} · {e.title}
                </strong>
                <b className="stage">{e.status}</b>
              </div>
              <Details entry={e} />
              {!!prior.length && (
                <details>
                  <summary>Previous updates ({prior.length})</summary>
                  {prior.map((v) => (
                    <div key={v.revision}>
                      <strong>
                        {v.title} · {v.status}
                      </strong>
                      <Details entry={v} />
                    </div>
                  ))}
                </details>
              )}
              {write && (
                <div className="st-buttons">
                  <button
                    className="text"
                    onClick={() => compose(topicDraft(current, e))}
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
            <div className="st-row">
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
                      onChange={(e) => setKind(e.target.value as Entry["kind"])}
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
                      defaultValue={entry?.status}
                    >
                      {stages[kind].map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <label>
                  Title
                  <input
                    name="title"
                    required
                    maxLength={140}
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
                    onChange={(e) =>
                      setEvidence(e.target.value as Entry["evidence"])
                    }
                  >
                    {evidenceTypes.map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </label>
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
                          defaultValue={entry?.document_date ?? ""}
                        />
                      </label>
                      <label>
                        Reference number
                        <input
                          name="reference"
                          maxLength={180}
                          defaultValue={entry?.reference}
                        />
                      </label>
                    </div>
                    <label>
                      Public HTTPS link
                      <input
                        name="source"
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
