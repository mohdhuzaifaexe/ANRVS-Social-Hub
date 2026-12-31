"use client";

import { useEffect, useRef, useState } from "react";
import { Copy, PenLine, RefreshCw, ExternalLink } from "lucide-react";
import { estimateX, xPostLink, type Desk, type Draft, type Item } from "../lib/desk";
import type { XView } from "../lib/x-account";

const date = (value: string | number) =>
  new Date(value).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  }) + " IST";
const sampleText =
  "टांडा स्टेशन पर यात्रियों को किस सुविधा की सबसे ज़्यादा ज़रूरत है? 🚆 https://example.org/rail";
async function read(data?: Record<string, unknown>): Promise<XView> {
  const response = await fetch(
    data ? "/api/hub" : "/api/hub?xAccount=1",
    data
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }
      : { cache: "no-store" },
  );
  const result = await response.json();
  if (!response.ok) throw Error(result.error || "Reload X account.");
  return result;
}

function Connection({ busy }: { busy: boolean }) {
  const [view, setView] = useState<XView>();
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState("");
  const [remove, setRemove] = useState(false);
  const guard = useRef(false);
  useEffect(() => {
    let ignore = false;
    read()
      .then((next) => {
        if (!ignore) setView(next);
      })
      .catch((e) => {
        if (!ignore) setError(e.message);
      });
    return () => {
      ignore = true;
    };
  }, []);
  const pending = view?.pending,
    snapshot = view?.snapshot,
    account = snapshot?.account ?? pending;
  const live = view?.mode === "live",
    demo = view?.mode === "sample",
    locked = busy || waiting;
  async function act(action: string) {
    if (guard.current || busy) return;
    const paid = live && !!action && action !== "xDisconnect";
    if (
      paid &&
      !window.confirm(
        action === "xSync"
          ? "Read the X profile and up to 10 posts? This can use paid X credits."
          : "Verify the X profile? This can use paid X credits.",
      )
    )
      return;
    guard.current = true;
    setWaiting(true);
    setError("");
    try {
      const result = await read(
        action
          ? {
              action,
              mode: view?.mode,
              revision: view?.revision,
              acceptCost: paid,
              ...(action === "xPreview" ? {} : { accountId: account?.id }),
              ...(["xConnect", "xDisconnect"].includes(action) ? { confirm: true } : {}),
            }
          : undefined,
      );
      setView(result);
      setRemove(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to refresh X.");
    } finally {
      guard.current = false;
      setWaiting(false);
    }
  }
  return (
    <div className="x-connect">
      <div className="row">
        <strong>Read-only connection</strong>
        {view && (
          <span className="connection-state">
            {demo ? "Offline demo" : live ? "Live reads" : "Manual"}
          </span>
        )}
      </div>
      {demo && <p>Sample data only. No X login, API charges or public posts.</p>}
      {live && <p>Checking a profile or syncing posts may use X credits. No background sync.</p>}
      {view?.mode === "off" && (
        <p>
          Live reads are disabled or server access is missing. You can still use Copy and record a
          shared link.
        </p>
      )}
      {view && !account && (demo || live) && (
        <button disabled={locked} onClick={() => act("xPreview")}>
          {demo ? "Preview sample account" : "Preview X account"}
        </button>
      )}
      {account && (
        <div className="x-details">
          <strong>@{account.username}</strong>
          <small>
            Account ID {account.id} · Access until {date(account.expires)}
          </small>
          {pending && <small>Check the handle and ID. Confirm before {date(pending.until)}.</small>}
          {snapshot && (
            <small>
              {snapshot.synced ? "Last sync " + date(snapshot.synced) : "No posts synced yet"}
            </small>
          )}
          {remove ? (
            <>
              <p>
                Remove the X connection and cached posts? Shared links and drafts will stay in the
                Hub.
              </p>
              <div className="row">
                <button className="disconnect" disabled={locked} onClick={() => act("xDisconnect")}>
                  Confirm removal
                </button>
                <button disabled={locked} onClick={() => setRemove(false)}>
                  Cancel
                </button>
              </div>
            </>
          ) : (
            <div className="row">
              {pending && (
                <button
                  className="primary"
                  disabled={locked || (!demo && !live)}
                  onClick={() => act("xConnect")}
                >
                  {demo ? "Confirm sample X" : "Confirm X account"}
                </button>
              )}
              {snapshot && (
                <button
                  className="primary"
                  disabled={locked || (!demo && !live)}
                  onClick={() => act("xSync")}
                >
                  <RefreshCw />
                  Sync posts
                </button>
              )}
              <button
                disabled={locked}
                onClick={() => (pending ? act("xDisconnect") : setRemove(true))}
              >
                {pending ? "Cancel preview" : "Disconnect X"}
              </button>
            </div>
          )}
        </div>
      )}
      {waiting && <small role="status">Checking X…</small>}
      {error && (
        <>
          <span role="alert">{error}</span>
          <button disabled={locked} onClick={() => act("")}>
            Reload X
          </button>
        </>
      )}
      {snapshot?.synced && (
        <div className="x-feed">
          <strong>
            {snapshot.posts.length} {demo ? "sample " : ""}posts
            {snapshot.limited ? " · Partial list" : ""}
          </strong>
          {snapshot.posts.map((post) => (
            <article key={post.id}>
              <small>{date(post.created)}</small>
              <p dir="auto">{post.text}</p>
              {!demo && (
                <a
                  target="_blank"
                  rel="noreferrer"
                  href={"https://x.com/" + snapshot.account.username + "/status/" + post.id}
                >
                  View on X <ExternalLink size={13} />
                </a>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

export function XPanel({
  desk,
  open,
  compose,
  busy,
}: {
  desk: Desk;
  open: (item: Item) => void;
  compose: (draft: Draft) => void;
  busy: boolean;
}) {
  const [text, setText] = useState("");
  const [station, setStation] = useState("");
  const [note, setNote] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  const weight = estimateX(text);
  const approved = desk.items.filter((i) => i.platform === "X" && i.state === "Approved");
  const shared = desk.items.filter(
    (i) => i.platform === "X" && i.state === "Shared" && i.permalink,
  );
  const [link, setLink] = useState("");
  const checked = xPostLink(link);
  const found = checked && shared.find((i) => xPostLink(i.permalink)?.id === checked.id);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text.trim());
      setNote("Caption copied.");
    } catch {
      box.current?.focus();
      box.current?.select();
      setNote("Text selected. Use your device’s Copy command.");
    }
  }
  return (
    <section className="panel x-panel" aria-label="X account">
      <div className="account-header">
        <span className="x-icon" aria-hidden="true">
          X
        </span>
        <div>
          <h2>X (Twitter)</h2>
          <small>Prepare a caption and track manual sharing</small>
        </div>
        <span className="connection-state">Manual publishing</span>
      </div>
      <div className="x-layout">
        <div className="x-compose">
          <div className="row">
            <label htmlFor="x-caption">X caption</label>
            {desk.preview && !text && (
              <button
                className="text"
                onClick={() => {
                  setText(sampleText);
                  setNote("");
                }}
              >
                Try example
              </button>
            )}
          </div>
          <textarea
            id="x-caption"
            dir="auto"
            ref={box}
            rows={4}
            maxLength={5000}
            placeholder="Write in Hindi, Hinglish or English…"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setNote("");
            }}
          />
          <div className="x-length" data-over={weight > 280}>
            <span aria-live="polite">
              <b>{weight} / 280</b> estimated ·{" "}
              {weight > 280
                ? weight - 280 + " over the standard count"
                : 280 - weight + " remaining"}
            </span>
            <progress max={280} value={Math.min(weight, 280)} aria-label="Estimated X length" />
          </div>
          <small>
            Most emoji count as 2 and web links as 23. Check your actual limit in X. Longer captions
            can still be saved.
          </small>
          {desk.me.role !== "Viewer" && (
            <select
              aria-label="Station for X draft"
              value={station}
              onChange={(e) => setStation(e.target.value)}
            >
              <option value="">Choose station for draft</option>
              {desk.directory.map((s) => (
                <option key={s.station} value={s.station}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
          <div className="row">
            <button disabled={!text.trim()} onClick={copy}>
              <Copy />
              Copy caption
            </button>
            {desk.me.role !== "Viewer" && (
              <button
                className="primary"
                disabled={
                  busy || !text.trim() || !desk.directory.some((d) => d.station === station)
                }
                onClick={() =>
                  compose({
                    platform: "X",
                    kind: "Post",
                    category: "Feedback",
                    station,
                    body: text.trim(),
                    incoming: "",
                    source: "",
                    title: "",
                  })
                }
              >
                <PenLine />
                Open as draft
              </button>
            )}
          </div>
          {note && <small role="status">{note}</small>}
          <small>
            Unsaved text stays in this panel while it is open. Save a draft for team review before
            sharing.
          </small>
        </div>
        {desk.me.role === "Admin" ? (
          <Connection busy={busy} />
        ) : (
          <p>Admins manage account access. Use the approved version for manual sharing.</p>
        )}
      </div>
      <details className="x-tracker">
        <summary>
          Manual sharing · {approved.length} approved · {shared.length} tracked
        </summary>
        <p>
          Open the approved version, copy its text and post in X. Verify the account and use Record
          shared link on that version.
        </p>
        {approved.map((item) => (
          <button key={item.id} onClick={() => open(item)}>
            {item.title} · Revision {item.revision}
          </button>
        ))}
        <label>
          Check an X post link
          <input
            type="url"
            maxLength={1200}
            placeholder="https://x.com/handle/status/123"
            value={link}
            onChange={(e) => setLink(e.target.value)}
          />
        </label>
        {link.trim() && (
          <div role="status">
            {!checked ? (
              "Enter a post URL with a numeric status ID."
            ) : found ? (
              <button onClick={() => open(found)}>Already tracked · {found.title}</button>
            ) : (
              <p>
                {checked.url} · No match in this workspace. Link format only, no live lookup or
                save.
              </p>
            )}
          </div>
        )}
        {shared.slice(0, 5).map((item) => (
          <button key={item.id} onClick={() => open(item)}>
            {item.title} · Shared
          </button>
        ))}
      </details>
    </section>
  );
}
