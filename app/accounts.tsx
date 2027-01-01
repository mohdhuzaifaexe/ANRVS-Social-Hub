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
import { CloudPanel } from "./cloud-tools";
import { XPanel } from "./x-panel";
import { Instagram } from "./instagram";
import { FacebookFeed } from "./facebook-feed";
import type { Desk, Item, Draft } from "../lib/desk";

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
  comments,
  desk,
  busy,
  find,
  compose,
  open,
  save,
}: {
  desk: Desk;
  compose: (draft: Draft) => void;
  open: (item: Item) => void;
  busy: boolean;
  comments: () => void;
  find: (token: string, pageId?: string) => Promise<Page[]>;
  save: (data: Record<string, unknown>) => Promise<string | undefined>;
}) {
  const fb = desk.facebook;
  const admin = desk.me.role === "Admin";
  const linked = !!fb.page_id;
  const [step, show] = useState<"idle" | "token" | "choose" | "remove">("idle");
  const [direct, setDirect] = useState(false);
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
  function begin(byId: boolean) {
    reset();
    setDirect(byId);
    show("token");
  }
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
      setError("Selection expired. Start again with a fresh user token.");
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
  async function search(value: string, pageId?: string) {
    if (disabled) return;
    setError("");
    setPending(true);
    try {
      const pages = await find(value, pageId);
      const eligible = pages.filter((p) => !linked || p.id === fb.page_id);
      if (!eligible.length)
        throw new Error(
          "The connected Page is missing. Try reconnecting by Page ID.",
        );
      token.current = value;
      setList(eligible);
      if (pageId) pick(pageId);
      show("choose");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not find Pages.");
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="accounts-grid">
      {desk.hosted && admin && <CloudPanel accounts />}
      <XPanel desk={desk} compose={compose} open={open} busy={disabled || step !== "idle"} />
      <Instagram compose={compose} desk={desk} open={open} busy={disabled || step !== "idle"} />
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
            {!desk.hosted && <small>
              Post permission at connection · {fb.post_grant === true ? "Granted" :
                fb.post_grant === false ? "Not granted" : "Not checked"}
            </small>}
            <small>
              Insights permission at connection · {fb.insights_grant === true ? "Granted" :
                fb.insights_grant === false ? "Not granted" : "Not checked"}
            </small>
            {!desk.hosted && admin && fb.post_grant !== true && (
              <small>For direct posts, reconnect this Page with pages_manage_posts.</small>
            )}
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
        {desk.hosted && <p>{fb.ready?"Facebook reads enabled.":"Facebook reads off."} Sharing is manual. No scheduler runs here.</p>}
        {desk.preview ? (
          <p>Local preview uses saved Facebook data. Connection changes and live requests are off.</p>
        ) : admin ? (
          <>
            {!local && !desk.hosted ? (
              <p>
                Manage this connection from http://127.0.0.1:3000 on the Hub
                computer.
              </p>
            ) : (
              <>
                {desk.hosted && !fb.setupPage && (!linked || fb.status==="Reconnect") && <small>To connect, configure Facebook reads, Page ID, encryption key and temporary user token in Vercel Production. See CLOUD.md.</small>}
                {!desk.hosted && !fb.ready && (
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
                    {desk.hosted ? (
                      <button className="primary" disabled={disabled || !fb.setupPage}
                        onClick={()=>{setDirect(true); void search("",fb.setupPage);}}>
                        {pending?"Checking…":linked?"Preview reconnection":"Preview Page"}
                      </button>
                    ) : <><button
                      className="primary"
                      disabled={disabled || !fb.ready}
                      onClick={() => begin(false)}
                    >
                      <Link2 />
                      {linked ? "Reconnect" : "Connect Facebook"}
                    </button>
                    <button
                      disabled={disabled || !fb.ready}
                      onClick={() => begin(true)}
                    >
                      {linked ? "Reconnect by Page ID" : "Connect by Page ID"}
                    </button></>}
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
                      const form = e.currentTarget;
                      const input =
                        form.querySelector<HTMLInputElement>(
                          '[name="userToken"]',
                        )!;
                      const pageId = direct
                        ? form.querySelector<HTMLInputElement>(
                            '[name="pageId"]',
                          )!.value
                        : undefined;
                      const value = input.value.trim();
                      input.value = "";
                      void search(value, pageId);
                    }}
                  >
                    {direct && (
                      <label>
                        Facebook Page ID
                        <input
                          name="pageId"
                          type="text"
                          inputMode="numeric"
                          required
                          pattern="[0-9]{1,32}"
                          title="Enter the numeric Facebook Page ID"
                          defaultValue={fb.page_id ?? "113748470807318"}
                          readOnly={linked}
                          disabled={disabled}
                        />
                        <small>
                          Use the ID shown under the Page name in Meta Business
                          Suite.
                        </small>
                      </label>
                    )}
                    <label>
                      Temporary user access token
                      <input
                        name="userToken"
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
                      Paste a User Access Token from your Meta app. The Hub
                      keeps it in memory during selection. Never enter a Page
                      token or Facebook password.
                    </small>
                    <div className="row">
                      <button type="button" disabled={disabled} onClick={reset}>
                        Cancel
                      </button>
                      {!direct && (
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => setDirect(true)}
                        >
                          Connect by Page ID
                        </button>
                      )}
                      <button className="primary" disabled={disabled}>
                        {direct
                          ? pending
                            ? "Checking Page…"
                            : "Find Page by ID"
                          : pending
                            ? "Finding Pages…"
                            : "Find Pages"}
                      </button>
                    </div>
                  </form>
                )}
                {step === "choose" && (
                  <form
                    className="fb-step"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (disabled || !chosen || (!desk.hosted && !token.current)) return;
                      const data = {
                        ...action(
                          direct ? "facebookConnectById" : "facebookConnect",
                        ),
                        pageId: chosen.id,
                        token: desk.hosted ? undefined : token.current,
                      };
                      reset();
                      void save(data);
                    }}
                  >
                    {!direct && (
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
                    )}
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
                    {!direct && (
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => begin(true)}
                      >
                        Page missing? Connect by Page ID
                      </button>
                    )}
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
                      This cancels pending schedules and removes the stored Page token, feed, comments, analytics report,
                      follower history and manual labels from the Hub. Drafts and
                      Facebook posts stay unchanged. To
                      revoke the app’s access on Facebook, also remove it in
                      Facebook settings.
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
        {!desk.hosted && <div className="account-info">
          <ShieldCheck />
          <span>
            Admins can sync posts and selected comment threads for the team.
            Local admins can publish approved posts and replies after confirmation. Reconnecting or disconnecting cancels pending Facebook schedules. Calendar reminders stay in place.
          </span>
        </div>}
      </section>
      {linked && (
        <FacebookFeed
          comments={comments}
          desk={desk}
          compose={compose}
          open={open}
          checkReply={(postId, commentId, synced) =>
            save({ ...action("facebookCheckReply"), postId, commentId, synced })}
          syncComments={(postId) => save({ ...action("facebookComments"), postId })}
          canSync={admin && (desk.hosted ? fb.ready : local) && !desk.preview}
          busy={disabled || step !== "idle"}
          sync={() => save(action("facebookSync"))}
        />
      )}
      {admin && !desk.preview && !desk.hosted && (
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
              <code>pages_read_engagement</code>. For the comments inbox, also
              request <code>pages_read_user_content</code>. For direct replies only,
              add <code>pages_manage_engagement</code> with Page moderation access.
              To publish posts, add <code>pages_manage_posts</code> with Page content creation access.
              For optional Page and post metrics, add <code>read_insights</code> with Page analysis access.
              Grant access to the Samiti Page.
            </li>
            <li>
              Choose Connect by Page ID to look up the Samiti Page directly, or
              Connect Facebook to browse managed Pages. Paste the user token
              privately. Confirm the Page name and ID before saving. Keep tokens
              out of messages and screenshots.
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
