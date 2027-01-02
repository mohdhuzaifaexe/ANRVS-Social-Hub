"use client";
import { useEffect, useRef, useState } from "react";
import type { Draft } from "../lib/desk";
import type { Assistance, AssistInput } from "../lib/reply-assist";

type Props = {
  draft: Pick<Draft, "station" | "platform" | "incoming" | "facebook_comment" | "body">;
  style: AssistInput["style"];
  instagram?: AssistInput["instagram"];
  mode: "off" | AssistInput["mode"];
  issues?: string[];
  busy: boolean;
  blocked: boolean;
  apply: (body: string) => void;
};

export function ReplyAssist({ draft, instagram, style, mode, issues, busy, blocked, apply }: Props) {
  const [reply, setReply] = useState<Assistance>();
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const gemini = mode === "gemini";
  const sample = mode === "sample",
    off = mode === "off";
  const { station, platform, incoming, facebook_comment, body } = draft;
  const review = blocked || incoming.trim().length < 4 || incoming.trim().length > 1200;
  async function ask() {
    if (request.current || busy || review || off) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setNotice("");
    setReply(undefined);
    try {
      const response = await fetch("/api/hub", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "replyAssist",
          mode,
          station,
          platform,
          incoming,
          linked: facebook_comment || undefined,
          instagram,
          style,
        }),
        signal: controller.signal,
      });
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok || data.mode !== mode || !data.result) {
        setNotice(data.error || "No verified result. Use a Hindi template above.");
        return;
      }
      setReply(data.result);
      if (!sample)
        setNotice(
          (gemini
            ? "Team requests left today (IST) at reservation: "
            : "Requests left this month at the time of reservation: ") + data.remaining,
        );
    } catch {
      if (!controller.signal.aborted)
        setNotice("Assistance unavailable. Use a Hindi template above.");
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }
  return (
    <section className="reply-assist" aria-label="AI reply assistance">
      <div className="idea-top">
        <strong>AI reply assistance</strong>
        <small>
          {off ? "Off" : sample ? "Offline demo" : gemini ? "Google Gemini" : "Local Ollama"}
        </small>
      </div>
      <small>
        {off
          ? "A provider and usage limit must be configured first. The three Hindi templates remain available."
          : review
            ? "Check the station and use one complete, non-sensitive comment of 4–1,200 characters."
            : sample
              ? "Preview a Hindi reply using local rules and station records. No model is called."
              : gemini
                ? "Google receives the topic, style, question type and evidence category. Your comment, station and documents stay in the workspace. Each attempt counts against the daily team limit."
                : "Only the station and topic codes, question type, evidence category and style go to the local model. Each request counts toward the monthly limit, even if it fails."}
      </small>
      {off && issues && issues.length > 0 && (
        <div role="status">
          <strong>Vercel Production settings</strong>
          <ul>
            {issues.map((issue) => <li key={issue}>{issue}</li>)}
          </ul>
          <small>Save the changes, redeploy Production and refresh this page.</small>
        </div>
      )}
      {!off && !review && (
        <button className="text" type="button" disabled={pending || busy} onClick={ask}>
          {pending
            ? "Checking…"
            : sample
              ? "Preview suggestion"
              : gemini
                ? "Ask Gemini"
                : "Ask local model"}
        </button>
      )}
      <div role="status">
        {notice && <small>{notice}</small>}
        {reply && !review && (
          <>
            <strong>Suggested reply · {style}</strong>
            <p lang="hi">{reply.suggestedReply}</p>
            <dl>
              <dt>Source reference</dt>
              <dd>{reply.sourceReference}</dd>
              <dt>Unanswered question</dt>
              <dd lang="hi">{reply.unansweredQuestion}</dd>
              <dt>Escalation reason</dt>
              <dd>{reply.escalationReason}</dd>
            </dl>
            <small>Check the source and route. Only the reply text will be copied.</small>
            <button
              type="button"
              className="primary"
              disabled={busy || pending || body.trim() === reply.suggestedReply}
              onClick={() => {
                if (!body.trim() || confirm("Replace your current reply with this suggestion?"))
                  apply(reply.suggestedReply);
              }}
            >
              Use in draft
            </button>
          </>
        )}
      </div>
    </section>
  );
}
