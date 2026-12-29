"use client";

import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  Link2,
  RefreshCw,
  ShieldCheck,
  Unlink,
} from "lucide-react";
import type { Desk } from "../lib/desk";

type Page = { id: string; name: string };
function when(iso: string | null) {
  return iso
    ? new Date(iso).toLocaleString("en-IN", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Asia/Kolkata",
      }) + " IST"
    : "Never";
}

export function Accounts({
  desk,
  busy,
  find,
  save,
}: {
  desk: Desk;
  busy: boolean;
  find: (token: string) => Promise<Page[]>;
  save: (data: Record<string, unknown>) => Promise<string | undefined>;
}) {
  const fb = desk.facebook;
  const admin = desk.me.role === "Admin";
  const linked = !!fb.page_id;
  const [step, show] = useState<"idle" | "token" | "choose" | "remove">("idle");
  const [list, setList] = useState<Page[]>([]);
  const [choice, pick] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const token = useRef("");
  const chosen = list.find((p) => p.id === choice);
  const local =
    typeof window !== "undefined" &&
    window.location.hostname === "127.0.0.1" &&
    window.location.protocol === "http:";
  const disabled = busy || pending;
  function reset() {
    token.current = "";
    setList([]);
    pick("");
    setError("");
    show("idle");
  }
  useEffect(() => {
    if (step !== "choose") return;
    const timer = setTimeout(() => {
      reset();
      setError("Selection expired. Find Pages again.");
    }, 300000);
    return () => {
      clearTimeout(timer);
      token.current = "";
    };
  }, [step]);
  const action = (name: string) => ({
    action: name,
    revision: fb.revision,
    pageId: fb.page_id,
  });
  async function search(value: string) {
    if (disabled) return;
    setError("");
    setPending(true);
    try {
      const pages = await find(value);
      const eligible = pages.filter((p) => !linked || p.id === fb.page_id);
      if (!eligible.length)
        throw new Error(
          "The connected Page is missing. Check Page access before reconnecting.",
        );
      token.current = value;
      setList(eligible);
      show("choose");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not find Pages.");
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="accounts-grid">
      <section className="panel facebook">
        <div className="account-header">
          <span className="fb-logo" aria-hidden="true">
            f
          </span>
          <div>
            <h2>Facebook Page</h2>
            <small>One Page for the whole team</small>
          </div>
          <span className="connection-state" data-state={fb.status}>
            {fb.status === "Verified" && <CheckCircle2 />}
            {fb.status}
          </span>
        </div>
        {linked ? (
          <div className="page-summary">
            <a
              href={"https://www.facebook.com/" + fb.page_id}
              target="_blank"
              rel="noreferrer"
            >
              {fb.name} <ExternalLink size={15} />
            </a>
            <small>Page ID · {fb.page_id}</small>
            <dl>
              <div>
                <dt>Last verified</dt>
                <dd>{when(fb.verified)}</dd>
              </div>
              <div>
                <dt>Last check</dt>
                <dd>{when(fb.checked)}</dd>
              </div>
            </dl>
            {fb.status === "Reconnect" && (
              <p>
                Access needs attention. Reconnect this Page with a fresh user
                token.
              </p>
            )}
            {fb.status === "Check failed" && (
              <p>
                Access is uncertain. Retry the check when the network is
                available.
              </p>
            )}
          </div>
        ) : (
          <p>
            Connect the Samiti Page to verify its identity and keep its access
            status visible to the team.
          </p>
        )}
        {admin ? (
          <>
            {!local ? (
              <p>
                Manage this connection from http://127.0.0.1:3000 on the Hub
                computer.
              </p>
            ) : (
              <>
                {!fb.ready && (
                  <p>
                    Start the Hub with START.cmd to load the local connection
                    key.
                  </p>
                )}
                {step === "idle" && (
                  <div className="row">
                    {linked && (
                      <button
                        disabled={disabled || !fb.ready}
                        onClick={() => save(action("facebookCheck"))}
                      >
                        <RefreshCw />
                        Check access
                      </button>
                    )}
                    <button
                      className="primary"
                      disabled={disabled || !fb.ready}
                      onClick={() => {
                        setError("");
                        show("token");
                      }}
                    >
                      <Link2 />
                      {linked ? "Reconnect" : "Connect Facebook"}
                    </button>
                    {linked && (
                      <button
                        className="disconnect"
                        disabled={disabled}
                        onClick={() => {
                          setError("");
                          show("remove");
                        }}
                      >
                        <Unlink /> Disconnect
                      </button>
                    )}
                  </div>
                )}
                {step === "token" && (
                  <form
                    className="fb-step"
                    autoComplete="off"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const input = e.currentTarget.querySelector("input")!;
                      const value = input.value.trim();
                      input.value = "";
                      void search(value);
                    }}
                  >
                    <label>
                      Temporary user access token
                      <input
                        type="password"
                        autoComplete="off"
                        spellCheck={false}
                        required
                        minLength={10}
                        maxLength={16384}
                        disabled={disabled}
                        placeholder="Paste from Graph API Explorer"
                      />
                    </label>
                    <small>
                      Use your own Meta app. The Hub asks Meta for managed Pages
                      and keeps this token in memory only during selection.
                      Never enter your Facebook password.
                    </small>
                    <div className="row">
                      <button type="button" disabled={disabled} onClick={reset}>
                        Cancel
                      </button>
                      <button className="primary" disabled={disabled}>
                        {pending ? "Finding Pages…" : "Find Pages"}
                      </button>
                    </div>
                  </form>
                )}
                {step === "choose" && (
                  <form
                    className="fb-step"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (disabled || !chosen || !token.current) return;
                      const data = {
                        ...action("facebookConnect"),
                        pageId: chosen.id,
                        token: token.current,
                      };
                      reset();
                      void save(data);
                    }}
                  >
                    <label>
                      Choose the Samiti Page
                      <select
                        required
                        value={choice}
                        disabled={disabled}
                        onChange={(e) => pick(e.target.value)}
                      >
                        <option value="">Select a Page</option>
                        {list.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} · {p.id}
                          </option>
                        ))}
                      </select>
                    </label>
                    {chosen && (
                      <strong>
                        {chosen.name} · Page ID {chosen.id}
                      </strong>
                    )}
                    <small>
                      Confirm the name and ID. The Hub verifies this Page and
                      saves its encrypted Page token. Selection expires in 5
                      minutes.
                    </small>
                    <div className="row">
                      <button type="button" onClick={reset}>
                        Cancel
                      </button>
                      <button
                        disabled={disabled || !chosen}
                        className="primary"
                      >
                        Confirm Page
                      </button>
                    </div>
                  </form>
                )}
                {step === "remove" && (
                  <div className="fb-step">
                    <strong>Disconnect {fb.name}?</strong>
                    <p>
                      This removes the stored Page token from the Hub. To revoke
                      the app’s access on Facebook, also remove it in Facebook
                      settings.
                    </p>
                    <div className="row">
                      <button disabled={disabled} onClick={reset}>
                        Cancel
                      </button>
                      <button
                        className="disconnect"
                        disabled={disabled}
                        onClick={() => save(action("facebookDisconnect"))}
                      >
                        Confirm disconnect
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
            {error && <p role="alert">{error}</p>}
            {busy && <small role="status">Updating connection…</small>}
          </>
        ) : (
          <small>Only an admin can manage this connection.</small>
        )}
        <div className="account-info">
          <ShieldCheck />
          <span>
            Page identity only. Publishing and replies are manual. No posts or
            comments are imported.
          </span>
        </div>
      </section>
      <section className="panel account-other">
        <h2>Other platforms</h2>
        <div>
          <b>Instagram</b>
          <small>Manual</small>
        </div>
        <div>
          <b>X</b>
          <small>Manual</small>
        </div>
        <p>Prepare drafts, plan posts and track shared links in the Hub.</p>
      </section>
      {admin && (
        <section className="panel account-steps">
          <h2>Facebook setup</h2>
          <ol>
            <li>
              Open{" "}
              <a
                href="https://developers.facebook.com/apps/"
                target="_blank"
                rel="noreferrer"
              >
                Meta for Developers
              </a>
              . Choose your app for managing a Facebook Page. Use an account
              with access to both the app and the Samiti Page.
            </li>
            <li>
              In{" "}
              <a
                href="https://developers.facebook.com/tools/explorer/"
                target="_blank"
                rel="noreferrer"
              >
                Graph API Explorer
              </a>
              , select that app and generate a user token with{" "}
              <code>pages_show_list</code> and{" "}
              <code>pages_read_engagement</code>. Grant access to the Samiti
              Page.
            </li>
            <li>
              Use Connect Facebook or Reconnect here, paste the token privately,
              then find and confirm your Page. Keep tokens out of messages and
              screenshots.
            </li>
          </ol>
          <small>
            Test tokens can expire. Check access again before relying on a saved
            status.
          </small>
        </section>
      )}
    </div>
  );
}
