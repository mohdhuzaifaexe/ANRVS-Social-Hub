"use client";
import { claimTypes, type Desk, type Entry } from "../lib/desk";
import { independentlyReviewed, readyForReview } from "../lib/evidence";

type EditorProps = {
  desk: Desk;
  entry?: Entry;
  kind: Entry["kind"];
  status: string;
  document: boolean;
  reset: () => void;
};

export function ProofEditor({ desk, entry, kind, status, document, reset }: EditorProps) {
  const p = entry?.proof;
  const writers = desk.members.filter((m) => m.active && m.role !== "Viewer");
  const inactive = p?.issue_owner && !writers.some((m) => m.id === p.issue_owner);
  return (
    <fieldset className="st-proof" disabled={!desk.proofReady}>
      <legend>Evidence &amp; outcome</legend>
      {!desk.proofReady && (
        <small>Preview only. Run local database setup to enable these fields.</small>
      )}
      <div className="pair">
        {kind === "Issue" && (
          <label>
            Issue owner
            <select name="issue_owner" defaultValue={p?.issue_owner ?? ""}>
              <option value="">Unassigned</option>
              {inactive && <option value={p?.issue_owner ?? ""}>Reassign inactive owner</option>}
              {writers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Claim type
          <select name="claim_type" defaultValue={p?.claim_type ?? ""} onChange={reset}>
            <option value="">Unspecified</option>
            {claimTypes.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
      </div>
      {document ? (
        <>
          <div className="pair">
            <label>
              Issuer
              <input name="issuer" maxLength={140} defaultValue={p?.issuer} onChange={reset} />
            </label>
            <label>
              Page or section
              <input name="page_ref" maxLength={60} defaultValue={p?.page_ref} onChange={reset} />
            </label>
          </div>
          <label>
            Exact excerpt
            <textarea
              name="excerpt"
              rows={3}
              maxLength={1500}
              defaultValue={p?.excerpt}
              onChange={reset}
            />
          </label>
          <small>
            Use a public passage without personal details. For independent review, complete the
            claim, issuer, page and excerpt, then check the original below. Each revision needs its
            own review.
          </small>
        </>
      ) : (
        <small>Select a source type to add an issuer, page and exact excerpt.</small>
      )}
      {kind === "Issue" && status === "Resolved" && (
        <label>
          Resolution proof
          <input
            name="resolution_proof"
            type="url"
            placeholder="https://"
            maxLength={1200}
            defaultValue={p?.resolution_proof}
          />
          <small>Leave blank if the resolution has no public proof.</small>
        </label>
      )}
      <details open={!!p?.correction_url}>
        <summary>Link a correction</summary>
        <label>
          Original post URL
          <input
            type="url"
            name="original_post"
            maxLength={1200}
            placeholder="https://"
            defaultValue={p?.original_post}
          />
        </label>
        <label>
          Correction URL
          <input
            type="url"
            name="correction_url"
            maxLength={1200}
            placeholder="https://"
            defaultValue={p?.correction_url}
          />
        </label>
        <small>Enter both public HTTPS links or leave both blank.</small>
      </details>
    </fieldset>
  );
}

export function readProof(fields: Record<string, FormDataEntryValue>) {
  const proof: Record<string, string | number | null> = {};
  for (const field of [
    "issuer",
    "page_ref",
    "excerpt",
    "claim_type",
    "original_post",
    "correction_url",
    "resolution_proof",
  ]) {
    proof[field] = String(fields[field] ?? "");
    delete fields[field];
  }
  proof.issue_owner = fields.issue_owner ? Number(fields.issue_owner) : null;
  delete fields.issue_owner;
  return proof;
}

type Props = { desk: Desk; e: Entry; busy?: boolean; review?: () => void };
export function ProofDetails({ desk, e, busy, review }: Props) {
  const p = e.proof;
  const resolved = e.kind === "Issue" && e.status === "Resolved";
  if (!p) return resolved ? <small>Resolved · No proof link recorded</small> : null;
  const member = (id: number) => desk.members.find((m) => m.id === id);
  const owner = p.issue_owner ? member(p.issue_owner) : null;
  const verified = independentlyReviewed(e);
  const eligible = readyForReview(e) && !verified;
  const other = desk.me.id !== e.actor && desk.me.id !== e.author;
  return (
    <>
      {p.issue_owner && (
        <small>
          Owner · {owner?.name ?? "Unavailable"}
          {(!owner?.active || owner.role === "Viewer") && " · Needs reassignment"}
        </small>
      )}
      {resolved && (
        <small>
          {p.resolution_proof ? "Resolution proof linked" : "Resolved · No proof link recorded"}
        </small>
      )}
      <details className="st-proof-view" key={e.revision}>
        <summary>
          {p.claim_type || "Evidence & outcome"}
          {verified
            ? " · Independently reviewed"
            : eligible
              ? " · Awaiting independent review"
              : ""}
        </summary>
        <div>
          {p.issuer && <span>Issuer · {p.issuer}</span>}
          {p.page_ref && <span>Page or section · {p.page_ref}</span>}
          {p.excerpt && <blockquote dir="auto">{p.excerpt}</blockquote>}
          {p.original_post && (
            <a href={p.original_post} target="_blank" rel="noreferrer">
              Original post
            </a>
          )}
          {p.correction_url && (
            <a href={p.correction_url} target="_blank" rel="noreferrer">
              Correction
            </a>
          )}
          {p.resolution_proof && (
            <a href={p.resolution_proof} target="_blank" rel="noreferrer">
              Resolution proof
            </a>
          )}
          {verified && (
            <small>
              Reviewed by {member(p.reviewer!)?.name ?? "Team member"} ·{" "}
              {new Date(p.reviewed_at!).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST
            </small>
          )}
          {review &&
            eligible &&
            (other && ["Admin", "Reviewer"].includes(desk.me.role) ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (
                    confirm(
                      "Have you checked the original document, issuer, date, page, excerpt and claim for this revision? This records your independent review only.",
                    )
                  )
                    review();
                }}
              >
                Confirm source review
              </button>
            ) : (
              <small>A different reviewer or admin must check this revision.</small>
            ))}
          {review && !verified && !eligible && e.evidence !== "None" && (
            <small>
              Complete the source details and document check to request independent review.
            </small>
          )}
        </div>
      </details>
    </>
  );
}
