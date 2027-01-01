"use client";
import { useEffect, useRef, useState } from "react";
import { Download, FileSpreadsheet, Upload, RotateCcw } from "lucide-react";
import type { Batch, Preview } from "../lib/tracker";

import {
  headers,
  columns,
  readExport,
  mappingProblem,
  projectExport,
} from "../lib/tracker-csv.mjs";

const fieldNames = [
  "External ID",
  "Station code",
  "Record type",
  "Title",
  "Document date",
  "Source URL",
  "Updated at",
];
function template() {
  const url = URL.createObjectURL(
    new Blob(["\uFEFF" + headers + "\r\n"], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "ANRVS-Tracker-template.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function example(code: string) {
  const line = (id: number, title: string, date = "2026-01-10") =>
    [
      "ANRVS-DEMO-" + id,
      code,
      "Issue",
      title,
      date,
      "https://example.org/sample",
      "2026-01-11T10:00:00+05:30",
    ].join(",");
  return [
    headers,
    line(1, "Platform lighting"),
    line(1, "Platform lighting"),
    line(2, "Waiting room"),
    line(2, "Drinking water"),
    line(3, "Lift access", "2026-02-30"),
  ].join("\n");
}
async function request<T>(body: object): Promise<T> {
  const response = await fetch("/api/hub", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error || "Refresh the workspace and try again.");
  return result;
}
type Props = { initialOpen: boolean; busy: boolean; code: string; refresh: () => Promise<unknown> };
type Summary = { created: number; revised: number; skipped: number; batch: string };
const stamp = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) + " IST";

export function TrackerImport({ initialOpen, busy, code, refresh }: Props) {
  const [open, setOpen] = useState(initialOpen),
    [pending, setPending] = useState(initialOpen);
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!initialOpen) return;
    panel.current?.focus({ preventScroll: true });
    panel.current?.scrollIntoView({ block: "start" });
    let active = true;
    request<{ ready: boolean; batches: Batch[] }>({ action: "trackerHistory" })
      .then((data) => {
        if (active) setHistory(data);
      })
      .catch(() => {
        if (active) setError("Could not load import history. Reopen the importer to retry.");
      })
      .finally(() => {
        if (active) setPending(false);
      });
    return () => {
      active = false;
    };
  }, [initialOpen]);
  const [filter, setFilter] = useState("All");
  const [search, setSearch] = useState("");
  const [file, setFile] = useState<ReturnType<typeof readExport> & { name: string }>(),
    [csv, setCsv] = useState("");
  const [sample, setSample] = useState(false),
    [preview, setPreview] = useState<Preview>();
  const [selected, select] = useState<number[]>([]);
  const [message, setMessage] = useState(""),
    [error, setError] = useState("");
  const [history, setHistory] = useState<{ ready: boolean; batches: Batch[] }>();
  const locked = busy || pending;
  const rows = preview?.rows ?? [];
  const available = !!preview?.ready && !sample;
  const problem = file ? mappingProblem(file.mapping, file.names.length) : "";
  const query = search.trim().toLowerCase().normalize("NFC");
  const shown = rows.filter(
    (r) =>
      (filter === "All" || filter === r.status) &&
      [r.code, r.name, r.title, r.id].some((v) =>
        v?.toLowerCase().normalize("NFC").includes(query),
      ),
  );
  const fresh = shown.filter((r) => r.status === "New" && r.eligible);
  const hidden = selected.filter((n) => !shown.some((r) => r.row === n)).length;
  function clear() {
    setFilter("All");
    setSearch("");
    setPreview(undefined);
    setCsv("");
    select([]);
    setError("");
    setMessage("");
  }
  async function run(task: () => Promise<void>) {
    if (locked) return;
    setPending(true);
    setError("");
    try {
      await task();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Check the import history before retrying.");
    } finally {
      setPending(false);
    }
  }
  async function recent() {
    setHistory(await request<{ ready: boolean; batches: Batch[] }>({ action: "trackerHistory" }));
  }
  function chooseFile(input?: File) {
    clear();
    setFile(undefined);
    if (!input) return;
    void run(async () => {
      if (input.size > 24576 || !input.name.toLowerCase().endsWith(".csv"))
        throw Error("Choose a CSV file up to 24 KiB.");
      let text: string;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(await input.arrayBuffer());
      } catch {
        throw Error("Save the CSV as UTF-8 and try again.");
      }
      setFile({ ...readExport(text), name: input.name });
    });
  }
  function show(demo: boolean) {
    void run(async () => {
      clear();
      if (!demo && !file) return;
      const text = demo ? example(code) : projectExport(file!);
      const data = await request<Preview>({ action: "trackerPreview", csv: text });
      setCsv(text);
      setSample(demo);
      setPreview(data);
    });
  }
  function apply() {
    if (
      hidden > 0 ||
      !available ||
      !preview ||
      !selected.length ||
      !confirm(
        "Import " +
          selected.length +
          " selected records into the local Hub? Reviewed corrections add revisions and reset document checks.",
      )
    )
      return;
    void run(async () => {
      const stamp = preview.stamp,
        ids = selected;
      clear();
      const result = await request<Summary>({
        action: "trackerImport",
        csv,
        stamp,
        rows: ids,
        confirm: true,
      });
      setMessage(
        "Imported · " +
          result.created +
          " new · " +
          result.revised +
          " revised · " +
          result.skipped +
          " skipped · Batch " +
          result.batch,
      );
      await refresh();
      await recent();
    });
  }
  function undo(batch: Batch) {
    if (
      !confirm(
        "Roll back batch " +
          batch.id +
          "? New records will be archived and previous versions restored without document checks. Later edits block the whole rollback.",
      )
    )
      return;
    void run(async () => {
      clear();
      const data = await request<{ undone: number }>({
        action: "trackerUndo",
        batch: batch.id,
        confirm: true,
      });
      setMessage("Rolled back " + data.undone + " records. Revision history was kept.");
      await refresh();
      await recent();
    });
  }
  return (
    <section
      ref={panel}
      tabIndex={-1}
      className="panel st-board tracker-import"
      aria-label="Railway Tracker import"
    >
      <div className="station-row">
        <div>
          <h2>
            <FileSpreadsheet size={20} />
            Railway Tracker
          </h2>
          <small>
            Review a CSV before adding station records. The original Tracker stays unchanged.
          </small>
        </div>
        <button
          disabled={locked}
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
            clear();
            setFile(undefined);
            if (!open) void run(recent);
          }}
        >
          {open ? "Close import" : "Import CSV"}
        </button>
      </div>
      {open && (
        <>
          <div className="tracker-upload">
            <label>
              Tracker CSV · UTF-8 · up to 24 KiB and 100 rows
              <input
                type="file"
                accept=".csv,text/csv"
                disabled={locked}
                onChange={(e) => chooseFile(e.target.files?.[0])}
              />
            </label>
            <button type="button" disabled={locked} onClick={template}>
              <Download size={16} /> CSV template
            </button>
            <button type="button" disabled={locked} onClick={() => show(true)}>
              Try sample
            </button>
          </div>
          {file && (
            <div className="tr-mapping">
              <strong>Match columns · {file.rows.length} rows</strong>
              <small>
                Check the suggested matches. Only mapped fields go to the Hub. Keep IDs as text,
                including leading zeros.
              </small>
              <div className="tr-columns">
                {columns.map((col, k) => (
                  <label key={col}>
                    {fieldNames[k]}
                    <select
                      value={file.mapping[k]}
                      disabled={locked}
                      onChange={(e) => {
                        const value = Number(e.target.value);
                        clear();
                        setFile({
                          ...file,
                          mapping: file.mapping.map((n, i) => (k === i ? value : n)),
                        });
                      }}
                    >
                      <option value={-1}>Choose column</option>
                      {(k === 4 || k === 5) && <option value={-2}>Leave blank</option>}
                      {file.names.map((name, i) => (
                        <option key={i} value={i}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
              <small role="status">
                {problem ||
                  "Unused columns: " +
                    (file.names.length - file.mapping.filter((i) => i >= 0).length)}
              </small>
              {file.mapping.includes(-2) && (
                <small>
                  Leave blank clears that reference on selected corrections. Check the previous
                  values in preview.
                </small>
              )}
              <button
                type="button"
                className="primary"
                disabled={locked || !!problem}
                onClick={() => show(false)}
              >
                <Upload size={16} /> Preview CSV
              </button>
            </div>
          )}
          <details>
            <summary>CSV headings and example</summary>
            <code>{headers}</code>
            <code>
              R-101,{code},Issue,Platform
              lighting,2026-01-10,https://example.org/notice,2026-01-11T10:00:00+05:30
            </code>
            <small>
              Use Issue, Demand or Project. The document date and public HTTPS URL may be blank.
              Times require a time zone. Remove private details before uploading.
            </small>
          </details>
          {history && !history.ready && (
            <small>Preview only until local database setup. No CSV rows can be saved yet.</small>
          )}
          {error && (
            <div role="alert" className="advice">
              {error}
            </div>
          )}
          <div role="status">{pending ? "Checking…" : message}</div>
          {preview && (
            <>
              <strong>
                {sample
                  ? "Sample preview · No changes can be saved"
                  : "File preview · " + file?.name}
              </strong>
              <div className="tracker-counts">
                {["New", "Duplicate", "Conflict", "Invalid"].map((label) => (
                  <span key={label}>
                    {label} <b>{rows.filter((r) => r.status === label).length}</b>
                  </span>
                ))}
              </div>
              <small>
                Review corrections individually. Links stay closed. New references are unchecked and
                cannot confirm an approval.
              </small>
              <div className="tr-filters">
                <input
                  type="search"
                  aria-label="Search preview"
                  placeholder="Find ID, station or title"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <select
                  aria-label="Preview status"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                >
                  {["All", "New", "Duplicate", "Conflict", "Invalid"].map((v) => (
                    <option key={v} value={v}>
                      {v === "All" ? "All statuses" : v}
                    </option>
                  ))}
                </select>
                <small role="status">
                  {shown.length} of {rows.length} rows
                </small>
              </div>
              {hidden > 0 && (
                <div className="advice">
                  {hidden} selected outside this view.{" "}
                  <button
                    className="text"
                    onClick={() => {
                      setSearch("");
                      setFilter("All");
                    }}
                  >
                    Show all rows
                  </button>
                </div>
              )}
              <div className="tracker-list" key={filter + ":" + search}>
                {!shown.length && <small>No matching rows.</small>}
                {shown.map((row) => (
                  <div className="tracker-row" key={row.row}>
                    <div>
                      <strong>
                        {row.row} · {row.id || "Missing ID"} · {row.name || row.code}{" "}
                        {row.name && "(" + row.code + ")"}
                      </strong>
                      <div>
                        {row.kind} · {row.title}
                      </div>
                      <small>{row.reason}</small>
                      {row.status !== "Invalid" && (
                        <small>
                          Incoming · {row.date || "Undated"} · {row.url || "No link"} · Updated{" "}
                          {row.updated}
                        </small>
                      )}
                      {row.previous && row.status === "Conflict" && (
                        <div className="advice">
                          Local v{row.revision} · {row.localTitle}
                          <br />
                          Previous import · {row.previous.title} · {row.previous.date || "Undated"}{" "}
                          · {row.previous.url || "No link"} · Updated {row.previous.updated}
                        </div>
                      )}
                    </div>
                    <div className="tracker-pick">
                      <b className="stage" data-status={row.status}>
                        {row.status}
                      </b>
                      {available && row.eligible && (
                        <label>
                          <input
                            type="checkbox"
                            disabled={locked}
                            checked={selected.includes(row.row)}
                            onChange={(e) =>
                              select(
                                e.target.checked
                                  ? [...selected, row.row]
                                  : selected.filter((n) => n !== row.row),
                              )
                            }
                          />
                          {row.status === "Conflict"
                            ? "Reviewed correction"
                            : "Select row " + row.row}
                        </label>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              {available && (
                <div className="station-row">
                  <button
                    className="text"
                    disabled={locked || (!selected.length && !fresh.length)}
                    onClick={() => select(selected.length ? [] : fresh.map((r) => r.row))}
                  >
                    {selected.length
                      ? "Clear selection"
                      : filter === "All" && !query
                        ? "Select new records"
                        : "Select visible new records"}
                  </button>
                  <button
                    className="primary"
                    disabled={locked || !selected.length || hidden > 0}
                    onClick={apply}
                  >
                    Import selected ({selected.length})
                  </button>
                </div>
              )}
            </>
          )}
          {!!history?.batches.length && (
            <details>
              <summary>Recent import batches ({history.batches.length})</summary>
              {history.batches.map((batch) => (
                <div key={batch.id} className="tracker-batch">
                  <strong>
                    {stamp(batch.created_at)} · {batch.actor} · {batch.count} records
                  </strong>
                  <small>Batch {batch.id}</small>
                  <details>
                    <summary>View affected records</summary>
                    {batch.items.map((item) => (
                      <div key={item.id}>
                        {item.code} · {item.id} · {item.title} · v{item.revision}
                      </div>
                    ))}
                  </details>
                  {batch.rolled_back_at ? (
                    <small>Rolled back {stamp(batch.rolled_back_at)}</small>
                  ) : (
                    <button disabled={locked} onClick={() => undo(batch)}>
                      <RotateCcw size={15} /> Roll back batch
                    </button>
                  )}
                </div>
              ))}
            </details>
          )}
        </>
      )}
    </section>
  );
}
