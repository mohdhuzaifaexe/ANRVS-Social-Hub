"use client";
import { useEffect, useState, useRef } from "react";
import { Activity, RefreshCw, Sparkles } from "lucide-react";
import type { Draft } from "../lib/desk";
import type { usage, health } from "../lib/cloud-social";

type Summary = {
  usage: Awaited<ReturnType<typeof usage>> | null;
  accounts?: Awaited<ReturnType<typeof health>>;
};
const date = (value: string) =>
  new Date(value).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });

export function CloudPanel({ accounts = false }: { accounts?: boolean }) {
  const [data, set] = useState<Summary>();
  const [failed, fail] = useState(false);
  const [tick, refresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fail(false);
    set(undefined);
    fetch("/api/hub?cloudStatus=1", { cache: "no-store", signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((value) => {
        if (!controller.signal.aborted) set(value);
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true);
      });
    return () => controller.abort();
  }, [tick]);
  const stats = data?.usage;
  const calls = stats?.days.at(-1)?.calls ?? 0;
  return (
    <section className={accounts ? "panel cloud-card" : "cloud-card cloud-usage"}>
      <div className="idea-top">
        <strong>
          <Activity size={17} /> {accounts ? "Account health" : "Gemini usage"}
        </strong>
        <button
          type="button"
          aria-label={accounts ? "Refresh account health" : "Refresh usage"}
          disabled={!data && !failed}
          onClick={() => refresh(tick + 1)}
        >
          <RefreshCw size={16} />
        </button>
      </div>
      {!data ? (
        <small role="status">
          {failed ? "Status unavailable. Try refreshing." : "Checking saved status…"}
        </small>
      ) : accounts ? (
        <>
          <div className="cloud-health">
            {data.accounts?.map((a) => (
              <div key={a.name}>
                <strong>{a.name}</strong>
                <span>{a.status}</span>
                {a.access && (
                  <span className={a.access.label.startsWith("Expire") ? "cloud-warn" : ""}>
                    {a.name === "Facebook" && a.access.until ? "Manual date · " : ""}
                    {a.access.label}
                    {a.access.until && " · " + date(a.access.until)}
                  </span>
                )}
                <small>{a.sync ? "Last sync · " + date(a.sync) : "No saved sync"}</small>
              </div>
            ))}
          </div>
          <small>
            Saved status · IST. Refresh reads the workspace only. Check access or sync below to
            verify with the provider.
          </small>
        </>
      ) : stats ? (
        <>
          <div className="idea-top">
            <b>
              {calls} of {stats.limit} today
            </b>
            <span>{Math.max(0, stats.limit - calls)} left</span>
          </div>
          <progress value={Math.min(calls, stats.limit)} max={stats.limit} />
          <small>Team captions and replies · Resets at midnight IST. Failed attempts count.</small>
          <details>
            <summary>
              Last 7 days · {stats.days.reduce((sum, d) => sum + d.calls, 0)} requests
            </summary>
            {stats.days.map((d) => (
              <div className="idea-top" key={d.day}>
                <span>{date(d.day + "T00:00:00Z")}</span>
                <b>{d.calls}</b>
              </div>
            ))}
          </details>
        </>
      ) : (
        <small>Gemini is off.</small>
      )}
    </section>
  );
}

export function CaptionHelp({
  draft,
  busy,
  apply,
}: {
  draft: Draft;
  busy: boolean;
  apply: (text: string) => void;
}) {
  const [topic, choose] = useState("service");
  const [style, select] = useState("Detailed");
  const [body, set] = useState("");
  const [notice, message] = useState("");
  const [pending, working] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const clear = () => {
    set("");
    message("");
  };
  async function ask() {
    if (busy || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    clear();
    working(true);
    try {
      const r = await fetch("/api/hub", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          action: "captionAssist",
          station: draft.station,
          platform: draft.platform,
          topic,
          style,
        }),
      });
      const result = await r.json();
      if (controller.signal.aborted) return;
      if (!r.ok || !result.body) {
        message(result.error || "Caption unavailable.");
        return;
      }
      set(result.body);
      message("Team requests left at reservation · " + result.remaining);
    } catch {
      if (!controller.signal.aborted) message("Caption unavailable. Try a station idea instead.");
    } finally {
      active.current = null;
      if (!controller.signal.aborted) working(false);
    }
  }
  return (
    <details className="cloud-caption">
      <summary>Suggest a Hindi caption with Gemini</summary>
      <div className="cloud-card">
        <small>
          Only the topic, style and platform go to Google. Each attempt uses one team request.
          Review the wording before saving.
        </small>
        <div className="cloud-options">
          <label>
            Topic
            <select
              disabled={pending}
              value={topic}
              onChange={(e) => {
                choose(e.target.value);
                clear();
              }}
            >
              <option value="service">Passenger service</option>
              <option value="halt">Train stops</option>
              <option value="amenities">Station facilities</option>
              <option value="access">Accessibility</option>
            </select>
          </label>
          <label>
            Style
            <select
              disabled={pending}
              value={style}
              onChange={(e) => {
                select(e.target.value);
                clear();
              }}
            >
              <option>Short</option>
              <option>Detailed</option>
              <option>Professional</option>
            </select>
          </label>
        </div>
        <button type="button" disabled={busy || pending || !draft.station} onClick={ask}>
          <Sparkles size={16} />
          {pending ? "Preparing…" : "Ask Gemini"}
        </button>
        {notice && <small role="status">{notice}</small>}
        {body && (
          <>
            <p lang="hi">{body}</p>
            <button
              type="button"
              className="primary"
              disabled={busy || pending}
              onClick={() => {
                if (
                  !draft.body.trim() ||
                  draft.body === body ||
                  confirm("Replace the current post text with this caption?")
                )
                  apply(body);
              }}
            >
              Use caption
            </button>
          </>
        )}
      </div>
    </details>
  );
}
