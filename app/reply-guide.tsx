"use client";
import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, PenLine, RefreshCw } from "lucide-react";
import { ReplyAssist } from "./reply-assist";
import type { Desk, Draft } from "../lib/desk";
import { analyzeComment } from "../lib/assistant";
import { attribution } from "../lib/analytics";
import { indiaDay } from "../lib/calendar";
import { spam } from "../lib/inbox";
import {
  checkClaim,
  duplicateReply,
  parentCaption,
  relatedRecords,
  replyOptions,
  replyStyles,
  sourceReply,
  sourceState,
} from "../lib/reply-guide";

type Props = {
  draft: Pick<
    Draft,
    "incoming" | "body" | "station" | "platform" | "facebook_comment"
  >;
  desk: Desk;
  id?: number;
  caption?: string;
  busy?: boolean;
  apply: (body: string, ref?: Draft["sourceRef"], source?: string) => void;
};

export function ReplyChecks({
  draft,
  desk,
  id,
}: Pick<Props, "draft" | "desk" | "id">) {
  const { body, platform } = draft;
  const match = useMemo(
    () => duplicateReply(body, desk.items, platform, id),
    [body, desk.items, platform, id],
  );
  const claim = checkClaim(body);
  if (!match && !claim) return null;
  return (
    <div className="advice">
      {match && (
        <span>
          {match.exact ? "Same" : "Similar"} wording in {platform} reply #
          {match.id} · {match.state}. Check both conversations.
        </span>
      )}
      {claim && (
        <span>
          Check the date, route and approval against the original document
          before review.
        </span>
      )}
    </div>
  );
}

export function ReplyHelp(props: Props) {
  const { draft, desk } = props;
  if (!draft.incoming.trim())
    return <small>Paste a comment to see Hindi reply options.</small>;
  if (spam(draft.incoming))
    return (
      <div className="advice">
        Possible spam. Check the original before drafting a reply.
      </div>
    );
  return (
    <Options
      key={JSON.stringify([
        draft.facebook_comment,
        desk.facebook.page_id,
        desk.facebook.revision,
        draft.incoming,
      ])}
      {...props}
    />
  );
}

function Options({ desk, draft, caption, busy, id, apply }: Props) {
  const { incoming, station, platform, facebook_comment: key, body } = draft;
  const { page_id, revision } = desk.facebook;
  const [style, setStyle] = useState(1);
  const [alternate, setAlternate] = useState(false);
  const [saved, setSaved] = useState<string>();
  const linked = !!(
    key &&
    page_id &&
    key.split(":")[0] === page_id &&
    platform === "Facebook"
  );
  useEffect(() => {
    if (caption !== undefined || !linked || !key) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function read(target: string) {
      try {
        const res = await fetch("/api/hub?facebookFeed=" + revision, {
          cache: "no-store",
          signal,
        });
        const data = res.ok ? await res.json() : null;
        if (!signal.aborted)
          setSaved(parentCaption(target, page_id, data?.posts ?? []));
      } catch {
        if (!signal.aborted) setSaved("");
      }
    }
    void read(key);
    return () => controller.abort();
  }, [key, linked, page_id, revision, caption]);
  const post = caption ?? saved ?? "";
  const result = useMemo(
    () => analyzeComment(incoming, post),
    [incoming, post],
  );
  const plan = useMemo(
    () => replyOptions(incoming, post, result, alternate),
    [incoming, post, result, alternate],
  );
  const records = useMemo(
    () => (result.sensitive ? [] : relatedRecords(desk.log, station, plan)),
    [desk.log, station, plan, result.sensitive],
  );
  const suggestion = plan.variants[style];
  const match = useMemo(
    () => duplicateReply(suggestion, desk.items, platform, id),
    [suggestion, desk.items, platform, id],
  );
  const conflict = useMemo(() => {
    if (!station || result.sensitive) return false;
    const { keys } = attribution(
      { id: "", link: "", text: incoming },
      "",
      [],
      desk.directory,
    );
    return keys.length > 0 && !keys.includes(station);
  }, [station, incoming, result.sensitive, desk.directory]);
  const today = indiaDay(Date.now());
  const waiting = linked && caption === undefined && saved === undefined;
  return (
    <div className="reply-help">
      <div className="idea-top">
        <strong>Suggested reply</strong>
        <small>Set {alternate ? 2 : 1} of 2</small>
      </div>
      <small>
        Likely tone · {result.tone} / {result.intent}
      </small>
      {!result.sensitive && (
        <small>
          {plan.implicit
            ? "Topic from saved post"
            : plan.topic
              ? "Comment"
              : plan.parent.length
                ? "Post topic"
                : "Comment only"}
          {plan.topic && " · " + plan.topic}
          {waiting
            ? " · Loading saved post…"
            : !post && key
              ? " · Saved post unavailable"
              : !plan.implicit && plan.parent.length
                ? (plan.topic ? " · Post topic · " : " · ") +
                  plan.parent.join(", ")
                : ""}
        </small>
      )}
      {conflict && (
        <div className="advice">
          The selected station differs from the comment. Check the route before
          saving.
        </div>
      )}
      {plan.mismatch && (
        <small>
          The comment may cover a different topic from the post. Check the
          original.
        </small>
      )}
      {result.multiple && (
        <small>Several points may need a reply. Review each one.</small>
      )}
      {result.sensitive ? (
        <div className="advice">
          Check for private details before saving. Suggestions do not redact the
          original.
        </div>
      ) : (
        plan.warn && (
          <div className="advice">
            Verify the source before making a claim. A survey or proposal alone
            cannot confirm approval.
          </div>
        )
      )}
      {records.length > 0 && (
        <details className="rg-records">
          <summary>Check station records ({records.length})</summary>
          <small>
            Internal references for the selected station. Verify the document
            and route. Only a checked document under 90 days old can supply a
            date. Notes, references and links stay out of the text.
          </small>
          {records.map((r, i) => {
            const state = sourceState(r.type, r.date, r.checked, today);
            const text =
              conflict ||
              plan.mismatch ||
              result.multiple ||
              plan.named.length > 1
                ? ""
                : sourceReply(r, plan.topic, today);
            return (
              <div key={i}>
                <strong>{r.title}</strong>
                <small>
                  {r.match ? "Topic match" : "Station only"} · {r.type}
                  {r.date && " · " + r.date}
                </small>
                <small
                  className={state === "Document checked" ? "" : "fb-warning"}
                >
                  {state}
                </small>
                {r.link && (
                  <a href={r.link} rel="noreferrer" target="_blank">
                    Open source <ArrowUpRight size={14} />
                  </a>
                )}
                {text && (
                  <>
                    <span lang="hi" className="rg-evidence">
                      {text}
                    </span>
                    <button
                      type="button"
                      className="text"
                      disabled={busy || waiting || body.trim() === text}
                      onClick={() => {
                        if (
                          confirm(
                            "Check that this document and route match the comment. Use this wording and replace the current reply and record link?",
                          )
                        )
                          apply(text, r.ref, r.link);
                      }}
                    >
                      <PenLine size={15} />
                      {state === "Document checked"
                        ? "Use dated reply"
                        : "Ask for an update"}
                    </button>
                  </>
                )}
              </div>
            );
          })}
        </details>
      )}
      <div
        className="idea-platforms rg-styles"
        role="group"
        aria-label="Reply style"
      >
        {replyStyles.map((name, i) => (
          <button
            type="button"
            key={name}
            aria-pressed={style === i}
            disabled={busy}
            onClick={() => setStyle(i)}
          >
            {name}
          </button>
        ))}
      </div>
      <p lang="hi" aria-live="polite">
        {suggestion}
      </p>
      {match && body.trim() !== suggestion && (
        <small className="fb-warning">
          {match.exact ? "Same" : "Similar"} wording in reply #{match.id} ·{" "}
          {match.state}. Try another style.
        </small>
      )}
      <div className="idea-top">
        <button
          type="button"
          className="text"
          disabled={busy}
          onClick={() => setAlternate((v) => !v)}
        >
          <RefreshCw size={15} /> New wording
        </button>
        <button
          type="button"
          className="text"
          disabled={busy || waiting || body.trim() === suggestion}
          onClick={() => {
            if (
              !body.trim() ||
              confirm("Replace your current reply with this suggestion?")
            )
              apply(suggestion);
          }}
        >
          <PenLine size={15} /> Use suggested reply
        </button>
      </div>
      {caption === undefined && desk.me.role !== "Viewer" && (
        <ReplyAssist
          key={JSON.stringify([station, platform, style, draft.incoming, draft.facebook_comment, body, post, desk.replyAssistance, desk.log.map(r => [r.topic, r.revision])])}
          draft={draft}
          apply={apply}
          style={replyStyles[style]}
          mode={desk.replyAssistance ?? "off"}
          issues={desk.me.role === "Admin" ? desk.replySetupIssues : undefined}
          busy={!!(busy || waiting)}
          blocked={!!(conflict || plan.mismatch || result.sensitive || result.multiple || (key && !linked))}
        />
      )}
    </div>
  );
}
