"use client";

import { useEffect, useRef, useState } from "react";
import { ReplyHelp, ReplyChecks } from "./reply-guide";
import { ExternalLink, X, Trash2 } from "lucide-react";
import { facebookCommentLink, type Desk } from "../lib/desk";
import {
  authorMatches,
  batchBodyLimit,
  batchSuggestion,
  privateReply,
  replyWarnings,
  type InboxRow,
} from "../lib/inbox";

type Props = {
  rows: InboxRow[];
  desk: Desk;
  close: () => void;
  saved: (count: number, state: string) => void;
};

export function ReplyBatch({ rows, desk, close, saved }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [changed, markChanged] = useState(false);
  // Freeze the selection and revision while the editor is open. The server
  // compares each original sync, assignment and check with this snapshot.
  const [page] = useState(() => ({
    pageId: desk.facebook.page_id,
    revision: desk.facebook.revision,
  }));
  const [entries, setEntries] = useState(() =>
    rows.map((row) => ({
      row,
      station: row.keys.length === 1 ? row.keys[0] : "",
      body: batchSuggestion(row),
      reviewed: false,
    })),
  );
  const warnings = replyWarnings(
    entries.map((e) => e.body),
    [], // Compare within this batch. ReplyChecks covers saved replies.
  );
  const valid =
    entries.length > 0 &&
    entries.every(
      (e) =>
        e.station &&
        e.body.trim() &&
        e.body.length <= batchBodyLimit &&
        !privateReply(e.body),
    );
  const checked = entries.filter((e) => e.reviewed).length;
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  function back() {
    if (
      !saving.current &&
      (!changed ||
        confirm(
          "Discard edits in this preview? Your inbox selection will remain.",
        ))
    )
      close();
  }
  function update(
    index: number,
    patch: { station?: string; body?: string; reviewed?: boolean },
  ) {
    setEntries((old) =>
      old.map((entry, i) =>
        i === index ? { ...entry, reviewed: false, ...patch } : entry,
      ),
    );
    markChanged(true);
  }
  async function save(target: "Draft" | "In review") {
    if (
      saving.current ||
      !valid ||
      (target === "In review" && checked !== entries.length)
    )
      return;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/hub", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "facebookDraftBatch",
          ...page,
          target,
          entries: entries.map(({ row, ...fields }) => ({
            ...fields,
            key: row.key,
            synced: row.synced,
            checked: row.comment.replyCheck!.checked,
            authorReview: row.review?.checked
              ? { version: row.review.version, profile: row.profileVersion }
              : undefined,
            assignmentVersion: row.comment.assignmentVersion ?? 0,
          })),
        }),
      });
      const result = await res.json();
      if (!res.ok) {
        setError(result.error || "Could not save replies. Refresh the inbox.");
        return;
      }
      if (result.state !== target || result.ids?.length !== entries.length)
        throw Error();
      saved(entries.length, target);
    } catch {
      setError(
        "Save status unknown. Refresh the inbox and check Replies before trying again.",
      );
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  return (
    <dialog
      className="br-dialog"
      ref={dialog}
      aria-label="Review reply drafts"
      onCancel={(e) => {
        e.preventDefault();
        back();
      }}
    >
      <div className="br-head">
        <div>
          <h2>Review reply drafts</h2>
          <small>
            {entries.length} selected · Local drafts only. Nothing will be
            published.
          </small>
        </div>
        <button aria-label="Close preview" disabled={busy} onClick={back}>
          <X size={18} />
        </button>
      </div>
      <div className="br-scroll">
        {entries.map(({ row, station, body, reviewed }, index) => {
          const member = desk.members.find((m) => m.id === row.owner);
          const problem = privateReply(body);
          const draft = { incoming: row.comment.text, station, body, platform: "Facebook" };
          return (
            <section key={row.key} className="br-entry">
              <div className="fb-feed-top">
                <strong>
                  #{index + 1} · {row.analysis.intent}
                </strong>
                <a
                  target="_blank"
                  rel="noreferrer"
                  href={facebookCommentLink(row.key)}
                >
                  View comment <ExternalLink size={13} />
                </a>
                {entries.length > 1 && (
                  <button
                    className="text"
                    aria-label={"Remove reply " + (index + 1)}
                    disabled={busy}
                    onClick={() => {
                      if (
                        (body !== batchSuggestion(row) || reviewed) &&
                        !confirm("Remove this edited reply from the preview?")
                      )
                        return;
                      setEntries(entries.filter((e) => e.row.key !== row.key));
                      markChanged(true);
                    }}
                  >
                    <Trash2 size={16} /> Remove
                  </button>
                )}
              </div>
              <small>
                Post · {row.post.text.slice(0, 135) || "No caption"}
                {row.post.text.length > 135 ? "…" : ""}
              </small>
              <blockquote dir="auto">{row.comment.text}</blockquote>
              <small className={row.changed ? "fb-warning" : undefined}>
                {row.stationHint}
                {authorMatches(row, "Checked by me")
                  ? " Author checked by you · Saved in your account."
                  : row.comment.authorUnknown !== false
                    ? " Author ID unavailable. Check the original before replying."
                    : " Author ID available. Check the original if unsure."}
              </small>
              {member && (
                <small>
                  Assigned to {member.name} · Saving makes you the writer.
                </small>
              )}
              {row.analysis.evidence && (
                <small className="fb-warning">
                  Verify the source before addressing this claim.
                </small>
              )}
              {row.repeat && (
                <small className="fb-warning">
                  Another comment on this post has the same wording. Check both
                  conversations.
                </small>
              )}
              <label>
                Station
                <select
                  disabled={busy}
                  value={station}
                  onChange={(e) => update(index, { station: e.target.value })}
                >
                  <option value="">Choose a station</option>
                  {desk.directory.map((s) => (
                    <option key={s.station} value={s.station}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <details className="rg-options">
                <summary>Hindi reply options</summary>
                <ReplyHelp
                  desk={desk}
                  caption={row.post.text}
                  busy={busy}
                  draft={draft}
                  apply={(body) => update(index, { body })}
                />
              </details>
              <label>
                Reply text
                <textarea
                  dir="auto"
                  rows={3}
                  disabled={busy}
                  value={body}
                  maxLength={batchBodyLimit}
                  onChange={(e) => update(index, { body: e.target.value })}
                />
              </label>
              <small>
                {body.length} / {batchBodyLimit}
              </small>
              <ReplyChecks desk={desk} draft={draft} />
              {problem && (
                <small className="fb-warning">
                  Remove contact or booking details before saving.
                </small>
              )}
              {warnings[index] && (
                <small className="fb-warning">{warnings[index]}</small>
              )}
              <label className="br-select">
                <input
                  type="checkbox"
                  disabled={busy || !station || !body.trim() || problem}
                  checked={reviewed}
                  onChange={(e) =>
                    update(index, { reviewed: e.target.checked })
                  }
                />{" "}
                I checked this reply and station
              </label>
            </section>
          );
        })}
      </div>
      <div className="br-footer">
        {error && (
          <div role="alert" className="fb-warning">
            {error}
          </div>
        )}
        <small role="status">
          {checked} of {entries.length} checked ·{" "}
          {!valid
            ? "Choose a station and enter valid text for each reply."
            : "Another reviewer must approve each reply before it can be sent."}
        </small>
        <div className="ci-actions">
          <button onClick={back} disabled={busy}>
            Cancel
          </button>
          <button onClick={() => save("Draft")} disabled={busy || !valid}>
            Save drafts ({entries.length})
          </button>
          <button
            className="primary"
            onClick={() => save("In review")}
            disabled={busy || !valid || checked !== entries.length}
          >
            Send for review ({entries.length})
          </button>
        </div>
      </div>
    </dialog>
  );
}
