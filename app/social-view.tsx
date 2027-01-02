"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Camera, MessagesSquare, ChartColumn, RefreshCw, Sparkles } from "lucide-react";
import {
  conversations,
  instagramStats,
  type Conversation,
  type reportFor,
} from "../lib/social-view";
import type { Desk, Draft } from "../lib/desk";
import type { IGView } from "../lib/instagram";
import type { InboxRow } from "../lib/inbox";
import type { health } from "../lib/cloud-social";
import { ReplyAssist } from "./reply-assist";
import { usePager } from "./pager";

const date = (value: string | number) =>
  new Date(value).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  }) + " IST";

type Report = {
  ig: ReturnType<typeof reportFor>;
  posts: number | null;
  accounts: Awaited<ReturnType<typeof health>>;
};

function useSaved<T>(desk: Desk, path: string) {
  const [state, set] = useState<{ desk: Desk; data?: T; failed?: boolean }>();
  const [tick, update] = useState(0);
  useEffect(() => {
    const stop = new AbortController();
    fetch("/api/hub?instagram=" + path, { cache: "no-store", signal: stop.signal })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((data) => {
        if (!stop.signal.aborted) set({ desk, data });
      })
      .catch(() => {
        if (!stop.signal.aborted) set({ desk, failed: true });
      });
    return () => stop.abort();
  }, [desk, path, tick]);
  return {
    ...(state?.desk === desk ? state : {}),
    retry: () => {
      set(undefined);
      update((n) => n + 1);
    },
  };
}
function Channel({ ig = false }: { ig?: boolean }) {
  return (
    <span className={"sv-channel " + (ig ? "sv-ig" : "sv-fb")}>
      {ig ? <Camera size={16} aria-hidden /> : <b aria-hidden>f</b>}
      {ig ? "Instagram" : "Facebook"}
    </span>
  );
}
const formats: Record<string, string> = {
  IMAGE: "Photos",
  VIDEO: "Videos",
  CAROUSEL_ALBUM: "Carousels",
  UNSUPPORTED: "Other",
};
function posts(n: number | null) {
  return display(n) + (n === 1 ? " post" : " posts");
}
function display(n: number | null | undefined) {
  return n == null ? "—" : n.toLocaleString("en-IN");
}

export function SocialReport({
  desk,
  now,
  go,
  details = false,
}: {
  desk: Desk;
  now: number;
  go: (page: number) => void;
  details?: boolean;
}) {
  const { data, failed, retry } = useSaved<Report>(
    desk,
    "report&revision=" + desk.facebook.revision,
  );
  const [days, range] = useState(0);
  if (failed)
    return (
      <button className="text" onClick={retry}>
        Retry social summary
      </button>
    );
  if (!data) return null;
  const { ig, accounts } = data;
  const fb = desk.facebook;
  const warnings = accounts.filter(
    (a) => a.access?.until && Date.parse(a.access.until) - now <= 7 * 86400000,
  );
  if (!ig && !warnings.length && (details || !fb.page_id)) return null;
  const stats = instagramStats(ig?.media ?? [], days, now);
  const count = stats.count;
  const measures = [
    ["Likes", stats.likes],
    ["Reported comments", stats.reported],
    ["Saved comments", stats.imported],
  ] as const;
  return (
    <section
      className="panel sv-report sv-stack"
      aria-label={details ? "Instagram analytics" : "Social overview"}
    >
      {warnings.map((a) => (
        <div role="status" className="sv-bar sv-alert" key={a.name}>
          <strong>
            {a.name} access{" "}
            {Date.parse(a.access!.until!) <= now ? "expired" : "expires within 7 days"} ·{" "}
            {date(a.access!.until!)}
            {a.name === "Facebook" ? " (manual date)" : ""}
          </strong>
          <button className="text" onClick={() => go(10)}>
            Check accounts <ArrowRight />
          </button>
        </div>
      ))}
      {details ? (
        ig && (
          <>
            <div className="sv-bar">
              <h2>
                <ChartColumn size={19} /> Instagram analytics
                {ig.mode === "sample" ? " · Sample" : ""}
              </h2>
              <div className="sv-actions" role="group" aria-label="Instagram publication dates">
                {[7, 28, 0].map((n) => (
                  <button key={n} aria-pressed={days === n} onClick={() => range(n)}>
                    {n ? n + " days" : "All saved"}
                  </button>
                ))}
              </div>
            </div>
            <small>
              {ig.synced
                ? "Media synced " + date(ig.synced)
                : "Sync media in Social accounts first."}{" "}
              · {ig.limited ? "Limited results" : "Saved window"} · By publication date in IST
            </small>
            <div className="sv-totals">
              <div>
                Posts<b>{count}</b>
                <small>In this selection</small>
              </div>
              {measures.map(([label, m]) => (
                <div key={label}>
                  {label}
                  <b>{display(m.sum)}</b>
                  <small>
                    {m.known} of {count} posts{" "}
                    {label === "Saved comments" ? "checked" : "with counts"}
                  </small>
                </div>
              ))}
            </div>
            {stats.formats.map((f) => (
              <div className="sv-format" key={f.type}>
                <strong>
                  {formats[f.type]} · {f.count}
                </strong>
                <progress
                  max={count}
                  value={f.count}
                  aria-label={formats[f.type] + " share of posts"}
                />
                <small>
                  {display(f.likes.sum)} likes · {display(f.reported.sum)} reported comments
                </small>
              </div>
            ))}
            <small>
              Counts reflect the latest media sync. A dash means unknown. Saved comments come from
              separate checks, up to 24 per post.{" "}
              {stats.partial > 0 && stats.partial + (stats.partial === 1 ? " check was partial." : " checks were partial.")}
            </small>
            <div className="sv-actions">
              <button onClick={() => go(12)}>Open inbox</button>
              <button className="text" onClick={() => go(10)}>
                Manage sync <ArrowRight />
              </button>
            </div>
          </>
        )
      ) : (
        <>
          <div className="sv-bar">
            <h2>Social overview</h2>
            <div className="sv-actions">
              <button className="text" onClick={() => go(11)}>
                Analytics
              </button>
              <button onClick={() => go(12)}>
                <MessagesSquare /> Combined inbox
              </button>
            </div>
          </div>
          <div className="sv-pair">
            <button onClick={() => go(10)}>
              <Channel />
              <span>
                <strong>
                  {fb.synced
                    ? posts(data.posts) + " · " + desk.unreadComments + " unread"
                    : fb.status}
                </strong>
                <small>{fb.synced ? date(fb.synced) : "Open Social accounts"}</small>
              </span>
            </button>
            <button onClick={() => go(10)}>
              <Channel ig />
              <span>
                <strong>
                  {ig?.synced
                    ? posts(count) + " · " + display(stats.imported.sum) + " saved comments"
                    : ig
                      ? "Sync media"
                      : "Connect account"}
                </strong>
                <small>
                  {ig?.mode === "sample" ? "Sample · " : ig?.mode === "off" ? "Reads off · " : ""}
                  {ig?.synced ? date(ig.synced) : "Open Social accounts"}
                </small>
              </span>
            </button>
          </div>
        </>
      )}
    </section>
  );
}

function InstagramDraft({
  row,
  view,
  desk,
  compose,
  busy,
}: {
  row: Conversation;
  view: IGView;
  desk: Desk;
  compose: (d: Draft) => void;
  busy: boolean;
}) {
  const [station, select] = useState("");
  const [style, choose] = useState<"Short" | "Detailed" | "Professional">("Detailed");
  const [pending, set] = useState(false);
  const [error, fail] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const draft: Draft = {
    platform: "Instagram",
    kind: "Reply",
    station,
    title: "Instagram feedback · " + date(row.date),
    category: "Feedback",
    source: "",
    incoming: row.text,
    body: "",
  };
  async function open(body: string) {
    if (!station || busy || pending || request.current) return;
    const stop = new AbortController();
    request.current = stop;
    set(true);
    try {
      const r = await fetch("/api/hub?instagram=revision", {
        cache: "no-store",
        signal: stop.signal,
      });
      const fresh = await r.json();
      if (
        !r.ok ||
        fresh.mode !== "live" ||
        fresh.account !== view.snapshot?.account.id ||
        fresh.revision !== view.revision
      )
        throw Error();
      if (!stop.signal.aborted) compose({ ...draft, body });
    } catch {
      if (!stop.signal.aborted) fail(true);
    } finally {
      request.current = null;
      if (!stop.signal.aborted) set(false);
    }
  }
  if (error) return <p role="alert">Refresh the workspace and check the comment again.</p>;
  return (
    <div className="sv-draft sv-stack">
      <small>
        Check the original first. This copies the comment into a team draft. Sharing stays manual.
      </small>
      <div className="sv-actions">
        <select
          aria-label="Reply station"
          value={station}
          disabled={pending}
          onChange={(e) => select(e.target.value)}
        >
          <option value="">Choose station</option>
          {desk.directory.map((s) => (
            <option key={s.station} value={s.station}>
              {s.name} · {s.code}
            </option>
          ))}
        </select>
        <button disabled={!station || busy || pending} onClick={() => open("")}>
          Open reply editor
        </button>
      </div>
      {station && desk.replyAssistance === "gemini" && (
        <>
          <div className="sv-actions">
            {(["Short", "Detailed", "Professional"] as const).map((s) => (
              <button
                key={s}
                disabled={pending}
                aria-pressed={style === s}
                onClick={() => choose(s)}
              >
                {s}
              </button>
            ))}
          </div>
          <ReplyAssist
            key={station + ":" + style}
            instagram={{ key: row.key, revision: view.revision }}
            mode="gemini"
            draft={draft}
            style={style}
            blocked={false}
            busy={busy || pending}
            apply={open}
          />
        </>
      )}
    </div>
  );
}

export function CombinedInbox({
  desk,
  busy,
  compose,
  accounts,
  rows,
  facebook,
  facebookState,
}: {
  desk: Desk;
  busy: boolean;
  compose: (d: Draft) => void;
  accounts: () => void;
  rows: InboxRow[];
  facebook: (key?: string) => void;
  facebookState: string;
}) {
  const { data: view, failed, retry } = useSaved<IGView>(desk, "inbox");
  const [channel, pick] = useState("All");
  const [query, search] = useState("");
  const [expanded, expand] = useState("");
  const list = useMemo(() => conversations(rows, view?.snapshot ?? null), [rows, view]);
  const term = query.toLowerCase().trim().normalize();
  const hits = list.filter(
    (r) =>
      (channel === "All" || channel === r.platform) &&
      (!term || (r.text + " " + r.post).toLowerCase().normalize().includes(term)),
  );
  const page = usePager()(
    hits,
    [channel, term, view?.revision, desk.facebook.revision],
    12,
    "Combined inbox",
  );
  const ready =
    desk.hosted &&
    view?.mode === "live" &&
    view.snapshot?.allowed &&
    view.snapshot.expires > Date.now();
  return (
    <section className="panel sv-inbox sv-stack">
      <div className="sv-bar">
        <h2>
          <MessagesSquare size={19} /> Combined inbox
        </h2>
        <div className="sv-actions">
          <button onClick={accounts}>
            <RefreshCw /> Social accounts
          </button>
          <button disabled={busy} onClick={() => facebook()}>
            Facebook tools <ArrowRight />
          </button>
        </div>
      </div>
      <small>
        Saved comments · Newest first · IST. Sync Instagram in Social accounts. The unread badge
        covers Facebook only.
      </small>
      {facebookState && <small role="status">{facebookState}</small>}
      {failed ? (
        <button onClick={retry}>Reload Instagram comments</button>
      ) : !view ? (
        <small role="status">Loading Instagram…</small>
      ) : !view.snapshot ? (
        <small>Connect Instagram to include its comments.</small>
      ) : (
        <small>
          {view.mode === "sample" ? "Sample Instagram · " : "Instagram · "}
          {view.snapshot.media.filter((m) => m.checked).length} of {view.snapshot.media.length}{" "}
          posts checked{view.snapshot.limited ? " · Limited results" : ""}
          {!ready ? " · Drafting unavailable" : ""}
        </small>
      )}
      <div className="sv-bar">
        <div className="sv-actions" role="group" aria-label="Comment platform">
          {["All", "Facebook", "Instagram"].map((p) => (
            <button
              key={p}
              aria-pressed={channel === p}
              onClick={() => {
                pick(p);
                expand("");
              }}
            >
              {p} · {p === "All" ? list.length : list.filter((r) => r.platform === p).length}
            </button>
          ))}
        </div>
        <input
          type="search"
          aria-label="Search combined inbox"
          placeholder="Search comments or posts"
          value={query}
          onChange={(e) => {
            search(e.target.value);
            expand("");
          }}
        />
      </div>
      {!hits.length && (
        <p role="status">
          {list.length ? "No matching comments." : "No visible comments in the loaded results."}
        </p>
      )}
      {page.rows.map((r) => (
        <article className="sv-thread" key={r.key}>
          <div className="sv-actions">
            <Channel ig={!r.facebookKey} />
            <small>{date(r.date)}</small>
          </div>
          <p dir="auto">{r.text}</p>
          {r.post && (
            <small className="sv-preview" dir="auto">
              {r.post}
            </small>
          )}
          <div className="sv-actions sv-target">
            {r.facebookKey ? (
              <button disabled={busy} onClick={() => facebook(r.facebookKey)}>
                Review on Hub <ArrowRight />
              </button>
            ) : (
              <>
                {r.link && (
                  <a href={r.link} target="_blank" rel="noreferrer">
                    View post
                  </a>
                )}
                {ready && !r.review && (
                  <button
                    disabled={busy}
                    aria-expanded={expanded === r.key}
                    onClick={() => expand(expanded === r.key ? "" : r.key)}
                  >
                    {desk.replyAssistance === "gemini" && <Sparkles />}
                    {expanded === r.key ? "Close reply" : "Prepare reply"}
                  </button>
                )}
              </>
            )}
          </div>
          {expanded === r.key && ready && !r.review && (
            <InstagramDraft
              key={view.revision}
              row={r}
              view={view}
              desk={desk}
              compose={compose}
              busy={busy}
            />
          )}
        </article>
      ))}
      {page.controls}
    </section>
  );
}
