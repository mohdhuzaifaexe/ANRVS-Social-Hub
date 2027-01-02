"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, ExternalLink, RefreshCw } from "lucide-react";
import type { Desk, Item, Draft } from "../lib/desk";
import { canDraftIG } from "../lib/social-view";
import type { IGView } from "../lib/instagram";

function date(value: string | number) {
  return (
    new Date(value).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      dateStyle: "medium",
      timeStyle: "short",
    }) + " IST"
  );
}

// Local illustrations for the two sample posts. No third-party image requests.
function SampleArt({ second }: { second: boolean }) {
  return (
    <svg
      className="ig-art"
      viewBox="0 0 312 210"
      role="img"
      aria-label={second ? "Sample route map" : "Sample station platform"}
    >
      <rect width="312" height="210" fill={second ? "#163d48" : "#a9ded6"} />
      {second ? (
        <>
          <path
            d="M-10 90L75 138 161 78 232 134 331 54M70 221L135 165 270 190"
            fill="none"
            stroke="#32616b"
            strokeWidth="22"
          />
          <path d="M-6 182L92 119H189L317 27" fill="none" stroke="#ffc566" strokeWidth="8" />
          {[
            [49, 147],
            [117, 119],
            [189, 119],
            [255, 72],
          ].map(([x, y]) => (
            <circle key={x} cx={x} cy={y} r="9" fill="#fff7dd" stroke="#e6a83c" strokeWidth="4" />
          ))}
          <text x="21" y="40" fontSize="17" fontWeight="700" fill="white">
            ROUTE SURVEY
          </text>
        </>
      ) : (
        <>
          <circle cx="244" cy="50" r="28" fill="#fff1b6" />
          <path d="M0 134L86 69 156 119 212 82 312 126V170H0" fill="#68afa1" />
          <path d="M0 140L312 128V210H0" fill="#dfbc87" />
          <path d="M-10 192L312 129M102 210L312 132" stroke="#4f4640" strokeWidth="5" />
          <path d="M45 52V161M155 52V139" stroke="#234653" strokeWidth="8" />
          <rect
            x="24"
            y="42"
            width="152"
            height="62"
            fill="#ffd05e"
            stroke="#234653"
            strokeWidth="4"
            rx="3"
          />
          <text x="100" y="80" textAnchor="middle" fill="#192e35" fontSize="18" fontWeight="700">
            PLATFORM 1
          </text>
        </>
      )}
    </svg>
  );
}

async function request(data?: Record<string, unknown>): Promise<IGView> {
  const res = await fetch(
    data ? "/api/hub" : "/api/hub?instagram=1",
    data
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }
      : { cache: "no-store" },
  );
  const result = await res.json();
  if (!res.ok) throw Error(result.error || "Reload Social accounts.");
  return result;
}

export function Instagram({
  desk,
  compose,
  open,
  busy,
}: {
  desk: Desk;
  compose: (d: Draft) => void;
  open: (i: Item) => void;
  busy: boolean;
}) {
  const admin = desk.me.role === "Admin";
  const [view, setView] = useState<IGView>();
  const [station, setStation] = useState("");
  const [choice, pick] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [remove, setRemove] = useState(false);
  const active = useRef(false);
  const [page, move] = useState(0);
  const [notice, notify] = useState("");
  const version = useRef(0);
  const approved = desk.items.filter(
    (i) => i.platform === "Instagram" && i.kind === "Post" && i.state === "Approved",
  );
  useEffect(() => {
    let ignore = false;
    const id = ++version.current;
    if (active.current) return;
    if (admin)
      request()
        .then((r) => {
          if (!ignore && version.current === id) {
            setView(r);
            setError("");
            pick("");
            setRemove(false);
          }
        })
        .catch((e) => {
          if (!ignore && version.current === id) setError(e.message);
        });
    return () => {
      ignore = true;
    };
  }, [admin, desk]);
  const saved = view?.snapshot;
  const selected = view?.choices?.find((a) => a.id === choice);
  const renewal = saved && view?.choices?.find(a => a.id === saved.account.id);
  const renewing = !!renewal;
  const demo = view?.mode === "sample";
  const off = view?.mode === "off";
  const locked = pending || busy;
  const size = 4;
  const media = saved?.media ?? [];
  const index = Math.max(0, Math.min(page, Math.ceil(media.length / size) - 1));
  const start = index * size;
  const group = media.slice(start, start + size);
  const windowSize = saved?.windowSize ?? 12;
  const canExtend = (saved?.moreMedia ?? (saved?.limited && media.length === 12)) && windowSize < 48;
  async function act(action: string, extra: Record<string, unknown> = {}) {
    if (active.current || busy) return;
    active.current = true;
    version.current++;
    notify("");
    setPending(true);
    setError("");
    try {
      const v = await request(
        action
          ? {
              action,
              mode: view?.mode,
              revision: view?.revision,
              ...(saved ? { accountId: saved.account.id } : {}),
              ...extra,
            }
          : undefined,
      );
      setView(v);
      if (action === "instagramRenew")
        notify("Access renewed. Saved posts and comments kept. Remove the temporary user token and redeploy.");
      if (action === "instagramBatch")
        notify("Updated comments for " + group.length + (group.length === 1 ? " post." : " posts.") + " Check each post for coverage.");
      if (action === "instagramOlder") {
        const count = v.snapshot?.media.length ?? 0;
        move(count > media.length ? Math.floor(media.length / size) : 0);
        notify(count + " recent posts loaded. The list starts with the newest post.");
      } else if (!["instagramComments", "instagramBatch", "instagramPreviewRenewal", "instagramRenew"].includes(action)) {
        move(0);
        setStation("");
      }
      setRemove(false);
      pick("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Try again later.");
    } finally {
      active.current = false;
      setPending(false);
    }
  }
  return (
    <section className="panel ig-panel" aria-label="Instagram">
      <div className="account-header">
        <span className="ig-icon">
          <Camera aria-hidden="true" />
        </span>
        <div>
          <h2>Instagram</h2>
          <small>
            {demo ? "Offline demo · Sample data only" : "Manual sharing · No automatic publishing"}
          </small>
        </div>
        <span className="connection-state">
          {admin && !view && !error
            ? "Loading…"
            : demo
              ? "Sample"
              : off || !admin || !view
                ? "Manual"
                : "Read only"}
        </span>
      </div>
      {admin && view && (
        <>
          {demo && (
            <p>
              Try account selection, media and comments without contacting Meta. Samples expire
              after 30 minutes of inactivity or a server restart.
            </p>
          )}
          {off && (
            <p>
              Live reads are off or server access is missing. A Business or Creator account linked
              to a Facebook Page is required.
            </p>
          )}
          {!off && !saved && !view.choices && (
            <div className="row">
              <button className="primary" disabled={locked} onClick={() => act("instagramFind")}>
                {demo ? "Try sample accounts" : "Find Instagram accounts"}
              </button>
              <small>Confirm the account before syncing</small>
            </div>
          )}
          {!saved && view.choices && (
            <div className="ig-choice">
              <label>
                Instagram account
                <select
                  aria-label="Instagram account"
                  value={choice}
                  onChange={(e) => pick(e.target.value)}
                  disabled={locked}
                >
                  <option value="">Choose an account</option>
                  {view.choices.map((a) => (
                    <option key={a.id} value={a.id}>
                      @{a.username} · {a.id}
                    </option>
                  ))}
                </select>
              </label>
              {view.notice && <small>{view.notice}</small>}
              {selected && (
                <>
                  <strong>
                    @{selected.username} · Instagram ID {selected.id} · Page {selected.page}
                  </strong>
                  <small>
                    {selected.allowed ? "Media and comments" : "Media only"} · Access until{" "}
                    {date(selected.expires)}
                  </small>
                </>
              )}
              <div className="row">
                <button
                  className="primary"
                  disabled={locked || !selected}
                  onClick={() =>
                    selected &&
                    act("instagramConnect", {
                      accountId: selected.id,
                      proof: selected.proof,
                      until: selected.until,
                      confirm: true,
                    })
                  }
                >
                  {demo ? "Confirm sample account" : "Confirm read-only account"}
                </button>
                <button disabled={locked} onClick={() => act("")}>
                  Cancel
                </button>
              </div>
            </div>
          )}
          {saved && (
            <>
              <div className="ig-choice">
                <strong>
                  @{saved.account.username} · Instagram ID {saved.account.id} · Page{" "}
                  {saved.account.page}
                </strong>
                <small>
                  Access until {date(saved.expires)} ·{" "}
                  {saved.synced ? "Last media sync " + date(saved.synced) : "No media sync yet"}
                </small>
                {saved.expires > Date.now() && saved.expires - Date.now() <= 7 * 86400000 &&
                  <small className="cloud-warn">Access expires within seven days. Plan a reconnection before {date(saved.expires)}.</small>}
                {saved.expires <= Date.now() && <p role="alert">Access expired. Saved posts and comments are still here. Disconnecting clears them.</p>}
                {!saved.allowed && <p>Comment permission missing. Check comments in Instagram.</p>}
                {view.mode === "live" && !remove && (
                  renewal ? (
                    <div className="sv-stack">
                      <strong>Renew @{renewal.username} · Page {renewal.page}</strong>
                      <small>New access until {date(renewal.expires)} · {renewal.allowed ? "Media and comments" : "Media only"}</small>
                      <small>Confirm within five minutes. Your saved posts and comments will stay here.</small>
                      <div className="row">
                        <button className="primary" disabled={locked}
                          onClick={() => act("instagramRenew", {
                            proof: renewal.proof, until: renewal.until, confirm: true,
                          })}>Confirm renewal</button>
                        <button disabled={locked} onClick={() => act("")}>Cancel</button>
                      </div>
                    </div>
                  ) : (
                    <div className="row">
                      <button disabled={locked} onClick={() => act("instagramPreviewRenewal")}>
                        Renew access
                      </button>
                      <small>Set a fresh user token on the server first. Review the match before saving.</small>
                    </div>
                  )
                )}
                {notice && <small role="status">{notice}</small>}
                {renewing ? null : remove ? (
                  <>
                    <p>
                      Remove this {demo ? "sample" : desk.hosted ? "hosted" : "local"} connection and its cached media and
                      comments? Drafts and Facebook schedules stay unchanged.
                    </p>
                    <div className="row">
                      <button
                        className="disconnect"
                        disabled={locked}
                        onClick={() => act("instagramDisconnect", { confirm: true })}
                      >
                        Confirm disconnect
                      </button>
                      <button disabled={locked} onClick={() => setRemove(false)}>
                        Cancel
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="row">
                    <button
                      className="primary"
                      disabled={locked || off || saved.expires <= Date.now()}
                      onClick={() => act("instagramSync")}
                    >
                      <RefreshCw size={16} />
                      Sync media
                    </button>
                    <button
                      className="disconnect"
                      disabled={locked}
                      onClick={() => setRemove(true)}
                    >
                      Disconnect Instagram
                    </button>
                  </div>
                )}
              </div>
              {saved.synced && (
                <div className="sv-stack">
                  <div className="sv-bar">
                    <strong aria-live="polite">{media.length ? (start + 1) + "–" + (start + group.length) + " of " : ""}{media.length} posts</strong>
                    <div className="sv-actions">
                      <button disabled={locked || !index} onClick={()=>move(index-1)}>Previous</button>
                      <button disabled={locked || start + size >= media.length} onClick={()=>move(index+1)}>Next</button>
                      {canExtend && <button disabled={locked || off || remove || renewing || saved.expires <= Date.now()}
                        onClick={()=>act("instagramOlder")}>Load older posts</button>}
                    </div>
                  </div>
                  <small>{saved.limited ? "Limited results" : "Recent snapshot"} · Up to {windowSize} posts and 24 comments per post.
                    {canExtend && " Load older posts expands the window by 12, up to 48."}</small>
                  {saved.allowed && group.length > 0 && <div className="sv-actions">
                    <button disabled={locked || off || remove || renewing || saved.expires <= Date.now()}
                      onClick={()=>act("instagramBatch",{mediaIds:group.map(m=>m.id)})}>
                      <RefreshCw/> Sync comments on this page ({group.length})
                    </button>
                    <small>{group.filter(m=>m.checked).length} of {group.length} checked · All posts on this page update together.</small>
                  </div>}
                </div>
              )}
              {desk.hosted && !off && saved.allowed && saved.expires > Date.now() && saved.media.some(m=>m.comments?.length) && (
                <label>Station for Instagram replies
                  <select value={station} onChange={e=>setStation(e.target.value)}>
                    <option value="">Choose a station</option>
                    {desk.directory.map(s=><option key={s.station} value={s.station}>{s.name} · {s.code}</option>)}
                  </select>
                  <small>Review the original first. A draft copies the visible comment to the team editor. Sharing stays manual.</small>
                </label>
              )}
              {saved.media.length > 0 && (
                <div className="ig-grid">
                  {group.map((m, i) => (
                    <article className="ig-card" key={m.id}>
                      {demo ? (
                        <SampleArt second={i === 1} />
                      ) : m.thumb ? (
                        <img className="ig-art" alt="Instagram media preview" src={m.thumb} />
                      ) : (
                        <div className="ig-missing">{start ? "Open Instagram for the preview" : "Thumbnail unavailable"}</div>
                      )}
                      <div className="ig-body">
                        <small>
                          {m.type === "CAROUSEL_ALBUM"
                            ? "Carousel"
                            : m.type === "IMAGE"
                              ? "Photo"
                              : m.type === "VIDEO"
                                ? "Video"
                                : "Unsupported media"}{" "}
                          · {date(m.date)}
                        </small>
                        <small>{m.likes ?? "—"} likes · {m.reported ?? "—"} comments on Instagram</small>
                        <p dir="auto">{m.caption || "No caption"}</p>
                        {m.link && (
                          <a href={m.link} target="_blank" rel="noreferrer">
                            View on Instagram <ExternalLink size={14} />
                          </a>
                        )}
                        {saved.allowed && (
                          <button
                            disabled={locked || off || remove || renewing || saved.expires <= Date.now()}
                            onClick={() => act("instagramComments", { mediaId: m.id })}
                          >
                            {m.checked ? "Refresh comments" : "Import comments"}
                          </button>
                        )}
                        {m.comments && (
                          <div className="ig-comments">
                            <strong>{m.comments.length} saved comments{m.partial && " · Partial"}</strong>
                            {m.checked && <small>Checked {date(m.checked)}</small>}
                            {m.comments.map((c) => (
                              <div key={c.id}>
                                <p dir="auto">{c.text || "No text"}</p>
                                <small>{date(c.date)}</small>
                                {desk.hosted && !off && saved.allowed && saved.expires > Date.now() && canDraftIG(c.text) && (
                                  <button type="button" disabled={locked || remove || renewing || !station}
                                    onClick={()=>compose({kind:"Reply",platform:"Instagram",station,category:"Feedback",
                                      title:"Instagram feedback",incoming:c.text,source:"",body:""})}>
                                    Draft Instagram reply
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </>
          )}
        </>
      )}
      {pending && <small role="status">Checking Instagram…</small>}
      {error && (
        <div className="row">
          <span role="alert">{error}</span>
          <button disabled={locked} onClick={() => act("")}>
            Reload Instagram
          </button>
        </div>
      )}
      <details className="ig-manual">
        <summary>Share manually · {approved.length} approved posts</summary>
        <p>
          Open the approved version, copy the caption and alt text, and download the images. Verify
          the Instagram account and upload in Instagram. Record the link in the Hub after sharing.
        </p>
        {approved.map((i) => (
          <button key={i.id} onClick={() => open(i)}>
            {i.title} · Revision {i.revision}
          </button>
        ))}
      </details>
    </section>
  );
}
