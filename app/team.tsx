"use client";
import { usePager } from "./pager";

import { useState } from "react";
import type { RetentionReport } from "../lib/retention";
import type { Desk } from "../lib/desk";
import { KeyRound, ShieldCheck, Users } from "lucide-react";

type Props = {
  desk: Desk;
  busy: boolean;
  act: (data: Record<string, unknown>) => Promise<void>;
  code: string;
  inviteId: number;
  copy: (text: string) => Promise<void>;
  copied: boolean;
};
const roles = ["Reviewer", "Creator", "Viewer"];
const date = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }) + " IST";

export function Team({ desk, busy, act, code, inviteId, copy, copied }: Props) {
  const { me, members } = desk;
  const self = members.find((m) => m.id === me.id);
  const [passwordError, setPasswordError] = useState("");
  const [query, setQuery] = useState("");
  const visible = members.filter((m) =>
    m.name.includes(query.trim().toLowerCase()),
  );
  const roster = usePager()(visible, [query], 10, "Member");
  const active = members.filter((m) => m.active).length;
  return (
    <div className="grid team-grid">
      <div className="team-stack">
        <section className="panel">
          <div className="title">
            <h2>
              <Users /> Members
            </h2>
            <small>
              {active} active · {members.length - active} suspended
            </small>
          </div>
          <input
            type="search"
            placeholder="Find a member"
            aria-label="Find a member"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {!visible.length && <p>No matching members.</p>}
          {roster.rows.map((m) => {
            const manage = (operation: string, role?: string) => {
              const prompt =
                operation === "role"
                  ? "Change " + m.name + " to " + role + " and sign them out?"
                  : operation === "suspend"
                    ? "Suspend " +
                      m.name +
                      " and end all their sessions? Their posts will remain."
                    : operation === "reactivate"
                      ? "Restore access for " + m.name + " as " + m.role + "?"
                      : "Sign " + m.name + " out of every session?";
              if (window.confirm(prompt))
                void act({
                  action: "memberAccess",
                  memberId: m.id,
                  version: m.access_version,
                  operation,
                  role,
                });
            };
            return (
              <article
                className="member-card"
                key={m.id + "-" + m.access_version}
                aria-label={m.name}
              >
                <div className="entry">
                  <span className="avatar">{m.name[0].toUpperCase()}</span>
                  <div className="subject">
                    <b>{m.name}</b>
                    {me.id === m.id ? " (you)" : ""}
                    <small>{m.role}</small>
                    {desk.editorialReady && desk.items.some(i => i.reviewer_id === m.id) && (
                      <small>{desk.items.filter(i => i.reviewer_id === m.id).length} reviews · {
                        m.active && ["Admin", "Reviewer"].includes(m.role) ? "Assigned" : "Needs reassignment"
                      }</small>
                    )}
                    {m.session_count !== null && (
                      <small>
                        {m.session_count} active sessions
                        {m.last_login
                          ? " · Last sign-in " + date(m.last_login)
                          : ""}
                      </small>
                    )}
                  </div>
                  <span className={m.active ? "tag t3" : "tag t2"}>
                    {m.active ? "Active" : "Suspended"}
                  </span>
                </div>
                {me.role === "Admin" &&
                  m.id !== me.id &&
                  m.role !== "Admin" && (
                    <details>
                      <summary>Manage access</summary>
                      {m.active ? (
                        <>
                          <form
                            className="role-form"
                            onSubmit={(e) => {
                              e.preventDefault();
                              manage(
                                "role",
                                String(
                                  new FormData(e.currentTarget).get("role"),
                                ),
                              );
                            }}
                          >
                            <select
                              aria-label={"Role for " + m.name}
                              name="role"
                              defaultValue={m.role}
                            >
                              {roles.map((r) => (
                                <option key={r}>{r}</option>
                              ))}
                            </select>
                            <button disabled={busy}>Save role</button>
                          </form>
                          <div className="row">
                            <button
                              disabled={busy || !m.session_count}
                              onClick={() => manage("signOut")}
                            >
                              Sign out everywhere
                            </button>
                            <button
                              className="warn"
                              disabled={busy}
                              onClick={() => manage("suspend")}
                            >
                              Suspend
                            </button>
                          </div>
                        </>
                      ) : (
                        <button
                          disabled={busy}
                          onClick={() => manage("reactivate")}
                        >
                          Reactivate
                        </button>
                      )}
                    </details>
                  )}
              </article>
            );
          })}
          {roster.controls}
        </section>
        <section className="panel">
          <h2>
            <ShieldCheck /> Your account
          </h2>
          <p>
            {me.name} · {me.role} · {self?.session_count ?? 0} active sessions
          </p>
          <button
            disabled={busy || (self?.session_count ?? 0) < 2}
            onClick={() => {
              if (confirm("Keep this session and sign out all others?"))
                void act({ action: "signOutOthers" });
            }}
          >
            Sign out other sessions
          </button>
          <details>
            <summary>
              <KeyRound /> Recovery code
            </summary>
            <p>
              {desk.hasRecovery
                ? "A recovery code is active. Generating a new one cancels the old one."
                : "No recovery code saved yet. Generate one now to reset a forgotten password."}
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (
                  desk.hasRecovery &&
                  !confirm("Replace your current recovery code?")
                )
                  return;
                const currentPassword = new FormData(e.currentTarget).get(
                  "currentPassword",
                );
                e.currentTarget.reset();
                void act({ action: "newRecovery", currentPassword });
              }}
            >
              <label>
                Verify password
                <input
                  type="password"
                  name="currentPassword"
                  autoComplete="current-password"
                  required
                  maxLength={128}
                />
              </label>
              <button disabled={busy} className="primary">
                {desk.hasRecovery
                  ? "Replace recovery code"
                  : "Generate recovery code"}
              </button>
            </form>
          </details>
          <details>
            <summary>
              <KeyRound /> Change password
            </summary>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const data = new FormData(e.currentTarget);
                if (data.get("newPassword") !== data.get("confirm")) {
                  setPasswordError("The new passwords do not match.");
                  return;
                }
                setPasswordError("");
                void act({
                  action: "password",
                  currentPassword: data.get("currentPassword"),
                  newPassword: data.get("newPassword"),
                });
              }}
            >
              <label>
                Current password
                <input
                  name="currentPassword"
                  type="password"
                  required
                  maxLength={128}
                  autoComplete="current-password"
                />
              </label>
              <label>
                New password
                <input
                  name="newPassword"
                  type="password"
                  required
                  minLength={12}
                  maxLength={128}
                  autoComplete="new-password"
                  placeholder="12–128 characters"
                />
              </label>
              <label>
                Confirm new password
                <input
                  name="confirm"
                  type="password"
                  required
                  minLength={12}
                  maxLength={128}
                  autoComplete="new-password"
                />
              </label>
              {passwordError && <p role="alert">{passwordError}</p>}
              <p>
                Changing your password signs you out on every device, including
                this one. Generate a fresh recovery code after signing back in.
              </p>
              <button className="primary" disabled={busy}>
                Change password and sign out
              </button>
            </form>
          </details>
        </section>
      </div>
      <div className="team-stack">
        {me.role === "Admin" && <Retention hosted={!!desk.hosted} />}
        {me.role === "Admin" && (
          <form
            className="panel"
            onSubmit={(e) => {
              e.preventDefault();
              void act({
                action: "invite",
                role: new FormData(e.currentTarget).get("role"),
              });
            }}
          >
            <h2>Invite a member</h2>
            <p>Share the code privately. It works once within 24 hours.</p>
            <label>
              Role
              <select name="role">
                {roles.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </label>
            <button className="primary" disabled={busy}>
              Create code
            </button>
            {code && (
              <>
                <small>Invitation #{inviteId}</small>
                <code>{code}</code>
                <button type="button" onClick={() => copy(code)}>
                  {copied ? "Copied" : "Copy code"}
                </button>
              </>
            )}
          </form>
        )}
        {me.role === "Admin" && (
          <section className="panel">
            <h2>Pending invites · {desk.invites.length}</h2>
            {!desk.invites.length && <p>No unused invitations.</p>}
            {desk.invites.map((inv) => (
              <div key={inv.invite_id} className="entry invite-entry">
                <div className="subject">
                  <b>
                    #{inv.invite_id} · {inv.role}
                  </b>
                  <small>Expires {date(inv.expires)}</small>
                </div>
                <button
                  className="warn"
                  aria-label={"Revoke invite " + inv.invite_id}
                  disabled={busy}
                  onClick={() => {
                    if (confirm("Cancel invitation #" + inv.invite_id + "?"))
                      void act({
                        action: "revokeInvite",
                        inviteId: inv.invite_id,
                      });
                  }}
                >
                  Revoke
                </button>
              </div>
            ))}
          </section>
        )}
        <section className="panel role-guide">
          <h2>Team permissions</h2>
          <p>
            <b>Admin</b> manages access, invites and reviews.
          </p>
          <p>
            <b>Reviewer</b> writes and reviews other members’ drafts.
          </p>
          <p>
            <b>Creator</b> writes and submits drafts.
          </p>
          <p>
            <b>Viewer</b> reads the shared workspace.
          </p>
        </section>
      </div>
    </div>
  );
}

function Retention({ hosted }: { hosted: boolean }) {
  const [days, setDays] = useState("");
  const [report, setReport] = useState<RetentionReport | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState("");
  return (
    <section className="panel retention">
      <h2>Retention preview</h2>
      <p>Try an age limit for this check. No policy is saved and nothing is deleted.</p>
      <form onSubmit={async e => {
        e.preventDefault();
        setWaiting(true);
        setReport(null);
        setError("");
        try {
          const response = await fetch("/api/hub?retentionDays=" + encodeURIComponent(days),
            { cache: "no-store" });
          const result = await response.json();
          if (!response.ok) throw Error(result.error || "Check your session and retry.");
          setReport(result);
        } catch (err) {
          setError(err instanceof Error ? err.message : "Could not run the check.");
        } finally {
          setWaiting(false);
        }
      }}>
        <label>Older than (days)
          <input type="number" min={1} max={36500} step={1} required value={days}
            disabled={waiting} onChange={e => {
              setDays(e.target.value);
              setReport(null);
              setError("");
            }} />
        </label>
        <button className="primary" disabled={waiting}>{waiting ? "Checking…" : "Dry run"}</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {report && (
        <div role="status">
          <p><b>Before {date(report.cutoff)}</b></p>
          <ul>
            <li>{report.sessions} sessions expired before this date</li>
            <li>{report.invites} invites expired before this date</li>
            <li>{report.images} unused General images for review ({Number(report.bytes).toLocaleString("en-IN")} bytes)</li>
          </ul>
          <p>Protected · {report.history} station records · {report.open} open items · {report.unresolved} items with pending or uncertain delivery</p>
          <small>Counts can overlap. Check external references manually. All drafts, schedules, evidence records, linked images and crops are excluded.</small>
        </div>
      )}
      <details>
        <summary>Backup and hosted access</summary>
        {hosted ? (
          <p>Run the private cloud-data.ps1 Backup command on the laptop for an encrypted content backup and restore drill. See CLOUD.md for exclusions. Keep a separate full Neon backup.</p>
        ) : <p>Keep this workspace local. Follow the offline restore drill in README.md and review the private report before considering hosting.</p>}
      </details>
    </section>
  );
}
