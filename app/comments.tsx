"use client";

import { useEffect, useState, useRef, useMemo } from "react";
import {
  RefreshCw,
  ExternalLink,
  PenLine,
  MessagesSquare,
  Timer,
  CheckCircle2,
  Inbox,
} from "lucide-react";
import { blocked, labels, privateReply } from "../lib/moderation.mjs";
import { CombinedInbox } from "./social-view";
import { ReplyBatch } from "./reply-batch";
import { FacebookInbox } from "./facebook-inbox";
import { analyzeComment } from "../lib/assistant";
import { attribution } from "../lib/analytics";
import {
  facebookCommentLink,
  type Desk,
  type Draft,
  type Item,
} from "../lib/desk";
import {
  inboxRows,
  authorMatches,
  authorViews,
  type AuthorView,
  batchLimit,
  selectable,
  batchSelection,
  checkState,
  replyBatches,
  orderRows,
  type CheckScope,
  responseStats,
  filters,
  duration,
  matches,
  spam,
  type Snapshot,
  type InboxRow,
} from "../lib/inbox";

const format = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});
const stamp = (date: string) => format.format(new Date(date)) + " IST";
const clean = (s: string) => s.trim().normalize().toLowerCase();
type Props = {
  initialComment?: string;
  desk: Desk;
  busy: boolean;
  open: (i: Item) => void;
  compose: (d: Draft) => void;
  reload: () => Promise<unknown>;
  accounts: () => void;
  save: (data: Record<string, unknown>) => Promise<string | undefined>;
};

export function Comments({
  initialComment,
  desk,
  busy,
  open,
  compose,
  reload,
  accounts,
  save,
}: Props) {
  const fb = desk.facebook;
  const local = desk.hosted ? fb.ready :
    window.location.hostname === "127.0.0.1" &&
    window.location.protocol === "http:";
  const localAdmin = local && desk.me.role === "Admin";
  const canSync = localAdmin && !desk.preview;
  const manager = localAdmin || (local && desk.me.role === "Reviewer");
  const [combined, showCombined] = useState(!initialComment);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [loadError, fail] = useState(false);
  const [error, setError] = useState("");
  const [status, message] = useState("");
  const [mode, setMode] = useState<CheckScope>("needed");
  const [order, setOrder] = useState("new");
  const [filter, choose] = useState("All");
  const [campaign, setCampaign] = useState(0);
  const [query, search] = useState("");
  const [station, locate] = useState("*");
  const [owner, assignFilter] = useState("*");
  const [post, pick] = useState("*");
  const [authorView, setAuthorView] = useState<AuthorView>("All authors");
  const [picked, pickRows] = useState<string[]>([]);
  const [preview, setPreview] = useState<InboxRow[]>();
  const [batchNotice, notify] = useState("");
  const canDraft = local && desk.me.role !== "Viewer";
  const [focus, thread] = useState<{ id: string; key: string }>();
  const [limit, more] = useState(15);
  const [working, work] = useState("");
  const [retry, refresh] = useState(0);
  const [scope, range] = useState(25);
  const task = useRef<AbortController | null>(null);
  const stop = useRef(false);
  useEffect(
    () => () => {
      task.current?.abort();
    },
    [],
  );
  useEffect(() => {
    const controller = new AbortController();
    setSnapshot(undefined);
    if (fb.page_id && fb.synced) {
      fail(false);
      fetch("/api/hub?facebookInbox=" + fb.revision, {
        cache: "no-store",
        signal: controller.signal,
      })
        .then((res) => {
          if (!res.ok) throw Error();
          return res.json();
        })
        .then((data) => {
          if (!controller.signal.aborted) setSnapshot(data);
        })
        .catch(() => {
          if (!controller.signal.aborted) fail(true);
        });
    }
    return () => controller.abort();
  }, [fb, retry]);
  useEffect(() => more(15), [filter, query, station, owner, post, authorView, campaign]);
  const rows = useMemo(
    () =>
      snapshot ? inboxRows(desk, snapshot, attribution, analyzeComment) : [],
    [desk, snapshot],
  );
  const unidentified = rows.filter((r) => r.comment.authorUnknown !== false).length;
  const members = desk.members.filter((m) => m.active && m.role !== "Viewer");
  const names = new Map(desk.directory.map((s) => [s.station, s.name]));
  const posts = snapshot?.posts ?? [];
  const selected = posts.find((p) => p.id === focus?.id);
  const targets =
    post === "*" ? posts.slice(0, scope) : posts.filter((p) => p.id === post);
  const locked = busy || !!working;
  const needle = clean(query);
  const searched = rows.filter(
    (r) =>
      (!campaign || snapshot?.campaignLinks?.[r.key]?.includes(campaign)) &&
      (post === "*" || r.post.id === post) &&
      (station === "*" ||
        (station === "" ? !r.keys.length : r.keys.includes(station))) &&
      (owner === "*" ||
        (owner === ""
          ? !r.owner
          : owner === "mine"
            ? r.owner === desk.me.id
            : String(r.owner) === owner)) &&
      (!needle || clean(r.comment.text + " " + r.post.text).includes(needle)),
  );
  const inAuthorView = (r: InboxRow) => authorMatches(r, authorView);
  const scoped = searched.filter(inAuthorView);
  function changeAuthors(view: AuthorView) {
    if (view === authorView) return;
    // Never bring an out-of-scope selection into a checked-only preview.
    pickRows((prev) => rows.filter((r) =>
      prev.includes(r.key) && inAuthorView(r) && authorMatches(r, view)
    ).map((r) => r.key));
    setAuthorView(view);
  }
  function toggleAuthor(r: InboxRow) {
    if (!local || locked || !snapshot) return;
    const undo = authorMatches(r, "Checked by me");
    if (!undo && !confirm(
      "Have you checked the original on Facebook and confirmed someone else wrote this comment? This check will be saved for your Hub account.",
    )) return;
    if (undo) pickRows((prev) => prev.filter((key) => key !== r.key));
    void run("facebookAuthorReview", {
      postId: r.post.id,
      commentId: r.comment.id,
      synced: r.synced,
      version: r.comment.assignmentVersion ?? 0,
      profileVersion: r.profileVersion,
      reviewVersion: r.review?.version ?? 0,
      checked: !undo,
    });
  }
  const stats = responseStats(scoped);
  const now = Date.now();
  const ordered = orderRows(
    scoped.filter((r) => matches(r, filter, now)),
    order,
  );
  // Bring the exact saved Page/post/comment into view even beyond the first 15.
  const [pinned, pin] = useState(initialComment);
  const highlighted = useRef<HTMLElement>(null);
  const match = pinned && ordered.find(r => r.key === pinned && !r.comment.hidden && !r.ignored);
  const visible = match ? [match, ...ordered.filter(r => r !== match)] : ordered;
  const targetKey = match ? match.key : "";
  useEffect(() => {
    if (!targetKey) return;
    highlighted.current?.focus({ preventScroll: true });
    highlighted.current?.scrollIntoView({ block: "start" });
  }, [targetKey]);
  const batches = replyBatches(scoped, mode, now);
  const total = batches.reduce((sum, b) => sum + b.commentIds.length, 0);
  const checking = working === "facebookCheckBatch";
  const eligible = visible.filter((r) => selectable(r, now));
  const selection = rows.filter(
    (r) => inAuthorView(r) && picked.includes(r.key) && selectable(r, now),
  );
  const selectedKeys = selection.map((r) => r.key);
  const nextSelection = batchSelection(visible, selectedKeys, now);
  const hiddenCount = selection.filter(
    (r) => !visible.slice(0, limit).includes(r),
  ).length;
  async function onSaved(count: number, target: string) {
    setPreview(undefined);
    pickRows([]);
    work("savingReplies");
    notify(
      target === "Draft"
        ? count + " saved in Replies as drafts."
        : count + " sent to the review queue. Each needs separate approval.",
    );
    message("");
    setError("");
    try {
      await reload();
    } catch {
      notify("Replies saved. Refresh the workspace to see them.");
    } finally {
      work("");
    }
  }
  const unread = rows.filter((r) => r.unread).length;
  const clear = () => {
    setCampaign(0);
    search("");
    locate("*");
    assignFilter("*");
    changeAuthors("All authors");
    pick("*");
    choose("All");
    setOrder("new");
  };
  const fields = (action: string) => ({
    action,
    pageId: fb.page_id,
    revision: fb.revision,
  });

  async function checkReplies() {
    if (!canSync || task.current || busy || !total) return;
    const controller = new AbortController();
    const signal = controller.signal;
    task.current = controller;
    stop.current = false;
    work("facebookCheckBatch");
    setError("");
    let done = 0,
      checked = 0,
      found = 0,
      incomplete = 0;
    let failure = "";
    try {
      for (const batch of batches) {
        if (stop.current || signal.aborted) break;
        message(`Checking Page replies · ${done} of ${total} processed…`);
        const res = await fetch("/api/hub", {
          method: "POST",
          signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...fields("facebookCheckBatch"), ...batch }),
        });
        const result = await res.json();
        if (!res.ok || result.connectionError) {
          failure =
            result.error || result.connectionError || "Reply check failed.";
          break;
        }
        if (
          ![result.checked, result.matched, result.incomplete].every(
            (v) => Number.isSafeInteger(v) && v >= 0,
          ) ||
          result.checked > batch.commentIds.length ||
          result.matched + result.incomplete > result.checked
        )
          throw Error();
        done += batch.commentIds.length;
        checked += result.checked;
        found += result.matched;
        incomplete += result.incomplete;
        if (!result.checked || done - checked >= 3) {
          failure =
            "Some replies could not be read. Check the connection before continuing.";
          break;
        }
      }
    } catch {
      failure = "Connection interrupted. Refresh before checking again.";
    } finally {
      if (!signal.aborted) {
        try {
          await reload();
        } catch {
          failure = "Refresh the workspace to see the latest results.";
        }
        message(
          (stop.current || failure ? "Stopped. " : "") +
            `Checked ${checked} of ${total} · ${found} Page matches · ${checked - found - incomplete} without a visible Page reply · ${incomplete} incomplete` +
            (checked < total
              ? " · " +
                (total - checked) +
                " failed or skipped. Earlier results may still appear."
              : ""),
        );
        setError(failure);
        work("");
      }
      task.current = null;
    }
  }
  async function run(action: string, extra: Record<string, unknown> = {}) {
    if (task.current || busy || !snapshot) return;
    const controller = new AbortController();
    task.current = controller;
    const signal = controller.signal;
    stop.current = false;
    work(action);
    setError("");
    message("");
    const sync = action === "facebookComments";
    let count = 0;
    const errors: string[] = [];
    try {
      for (const p of sync ? targets : [null]) {
        if (signal.aborted || stop.current) break;
        if (p)
          message(
            "Syncing post " +
              (count + errors.length + 1) +
              " of " +
              targets.length +
              "…",
          );
        const response = await fetch("/api/hub", {
          method: "POST",
          signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...fields(action),
            ...extra,
            ...(p ? { postId: p.id } : {}),
          }),
        });
        const result = await response.json();
        if (
          !response.ok ||
          result.connectionError ||
          (sync && !result.commentsSynced)
        ) {
          errors.push(
            (p ? stamp(p.published) + " · " : "") +
              (result.error || result.connectionError || "Sync failed."),
          );
          if (
            !sync ||
            result.connectionError ||
            [400, 401, 403, 409, 429].includes(response.status) ||
            errors.length >= 3
          )
            break;
        } else {
          count++;
          if (action === "facebookAuthorReview" && result.review) {
            const key = String(extra.postId) + ":" + String(extra.commentId);
            setSnapshot((old) => old && {
              ...old, reviews: { ...old.reviews, [key]: result.review },
            });
          }
        }
      }
      if (!signal.aborted) {
        if (sync)
          message(
            (stop.current ? "Stopped. " : "") +
              "Synced " +
              count +
              " of " +
              targets.length +
              " posts. Failed or skipped posts keep their previous comments.",
          );
        else if (count) {
          message(
            action === "facebookCampaignLink"
              ? "Campaign links updated locally."
              : action === "facebookModerate"
              ? "Team decision saved locally. Nothing changed on Facebook."
              : action === "facebookInboxSeen"
              ? "Marked all loaded comments as read for you."
              : action === "facebookAuthorReview"
                ? extra.checked ? "Author check saved for you." : "Author check undone."
              : action === "facebookOwnComment"
                ? extra.hide
                  ? "Hidden from the team inbox. Restore under Own comments."
                  : "Comment restored."
                : action === "facebookLinkProfile" ||
                    action === "facebookUnlinkProfile"
                  ? "Profile setting saved. Sync comments on all feed posts to update matches."
                  : "Assignment saved.",
          );
          if (action === "facebookInboxSeen" && filter === "New") choose("All");
        }
      }
    } catch {
      if (!signal.aborted) {
        message("");
        errors.push(
          "Connection interrupted. Refresh to check which updates were saved.",
        );
      }
    } finally {
      if (!signal.aborted) {
        try {
          if (action !== "facebookAuthorReview" || !count) await reload();
        } catch {
          errors.push("Refresh the workspace for current results.");
        }
        setError(errors.join(" "));
        work("");
      }
      task.current = null;
    }
  }
  function moderate(r: InboxRow, decision: "Ignore" | "Restore" | "Allow") {
    const note = decision === "Ignore"
      ? "Ignore for the whole team? Saved replies stay in the Hub. Pending reviews and approvals will be withdrawn."
      : decision === "Restore"
        ? "Restore to the team inbox? Previous approvals will not be restored."
        : "Mark this comment reviewed for the team? This does not approve any reply.";
    if (!confirm(note + " Nothing changes on Facebook.")) return;
    pickRows((keys) => keys.filter((key) => key !== r.key));
    setPreview(undefined);
    void run("facebookModerate", {
      postId: r.post.id, commentId: r.comment.id, synced: r.synced,
      version: r.comment.assignmentVersion ?? 0,
      decisionVersion: r.comment.moderation?.version ?? 0, decision,
    });
  }
  function draft(r: InboxRow) {
    if (
      r.pageOnly &&
      !confirm(
        "The Page has already replied. Prepare a follow-up after checking the conversation?",
      )
    )
      return;
    if (
      !r.pageOnly &&
      r.repeat &&
      !confirm(
        "Another comment on this post has the same wording. Check both conversations to avoid a duplicate reply. Continue drafting?",
      )
    )
      return;
    compose({
      kind: "Reply",
      platform: "Facebook",
      station: r.keys.length === 1 ? r.keys[0] : "",
      title: "Facebook reply · " + stamp(r.comment.created),
      incoming: r.comment.text,
      body:
        r.pageOnly || r.comment.truncated || spam(r.comment.text)
          ? ""
          : r.analysis.reply,
      category: "Feedback",
      source: "",
      facebook_comment: r.key,
    });
  }
  if (desk.me.role === "Admin" && combined)
    return <CombinedInbox desk={desk} busy={locked} compose={compose} accounts={accounts}
      rows={fb.page_id && fb.synced && !loadError ? rows : []}
      facebookState={!fb.page_id || !fb.synced ? "Sync the Facebook feed in Social accounts." :
        loadError ? "Facebook inbox unavailable. Refresh the workspace." : !snapshot ? "Loading Facebook…" : ""}
      facebook={(key) => {
        if (key) {
          setCampaign(0);
          choose("All");
          locate("*");
          assignFilter("*");
          pick("*");
          search("");
          changeAuthors("All authors");
        }
        pin(key);
        showCombined(false);
      }} />;
  const back = desk.me.role === "Admin" && <button className="text" disabled={locked}
    onClick={() => {pin(undefined);showCombined(true)}}>← Combined inbox</button>;
  if (!fb.page_id || !fb.synced)
    return (
      <section className="panel fb-empty">
        {back}
        <h2>Facebook comments</h2>
        <p>
          Connect your Facebook Page and sync the feed in Social accounts first.
        </p>
        <button onClick={accounts}>Social accounts</button>
      </section>
    );
  if (loadError)
    return (
      <section className="panel fb-empty" role="alert">
        {back}
        Could not open the latest inbox. Refresh the workspace.
        <button onClick={() => refresh(retry + 1)}>Retry</button>
      </section>
    );
  if (!snapshot) return <p role="status">Loading saved comments…</p>;
  if (selected && focus)
    return (
      <FacebookInbox
        key={selected.id}
        desk={desk}
        post={selected}
        posts={posts}
        canSync={canSync}
        busy={busy}
        open={open}
        compose={compose}
        origin={focus.key}
        select={(id) => thread(id ? { id, key: "other" } : undefined)}
        syncComments={(postId) =>
          save({ ...fields("facebookComments"), postId })
        }
        checkReply={(postId, commentId, synced) =>
          save({ ...fields("facebookCheckReply"), postId, commentId, synced })
        }
      />
    );
  return (
    <div className="ci fb-inbox">
      {back}
      <section className="panel ci-header">
        <div className="fb-feed-top">
          <div>
            <h2>Facebook comments</h2>
            <small>
              {fb.name} · {Object.keys(snapshot.threads).length} of{" "}
              {posts.length} posts synced · {rows.length} saved comments
            </small>
          </div>
          <div className="ci-actions">
            <button
              disabled={locked || !unread || !local}
              onClick={() =>
                run("facebookInboxSeen", { through: snapshot.sequence })
              }
            >
              Mark all as read ({unread})
            </button>
            {canSync && working !== "facebookComments" && (
              <>
                {post === "*" && (
                  <select
                    disabled={locked}
                    aria-label="Posts to sync"
                    value={scope}
                    onChange={(e) => range(Number(e.target.value))}
                  >
                    <option value="25">All feed posts</option>
                    {posts.length > 5 && <option value="5">Latest 5</option>}
                    {posts.length > 10 && <option value="10">Latest 10</option>}
                  </select>
                )}
                <button
                  className="primary"
                  disabled={
                    locked ||
                    !fb.ready ||
                    fb.status === "Reconnect" ||
                    !targets.length
                  }
                  onClick={() => run("facebookComments")}
                >
                  <RefreshCw size={16} />
                  {post === "*"
                    ? "Sync comments (" + targets.length + ")"
                    : "Sync this post"}
                </button>
              </>
            )}
            {working === "facebookComments" && (
              <button
                onClick={() => {
                  stop.current = true;
                  message("Stopping after the current post…");
                }}
              >
                Stop sync
              </button>
            )}
          </div>
        </div>
        <small>
          Up to 50 recent top-level comments per feed post.{" "}
          {desk.preview ? "Local preview uses saved comments. Facebook sync and profile linking are off." : canSync
            ? "Sync runs one post at a time. Stay on this page until it finishes."
            : "An admin can sync comments."}{" "}
          New means newly imported since you marked this inbox as read.
        </small>
        <details className="ci-own">
          <summary>
            Own comments ·{" "}
            {snapshot.counts.Page +
              snapshot.counts.Profile +
              snapshot.counts.Manual}{" "}
            hidden
            {unidentified > 0 && " · " + unidentified + " without an author ID"}
          </summary>
          <div className="ci-own-body">
            <small>
              Hidden from the team inbox · Page {snapshot.counts.Page} · Linked
              profile {snapshot.counts.Profile} · Manually hidden{" "}
              {snapshot.counts.Manual}. Sync comments to check older imports.
              Missing or different IDs can leave your own comments visible.
              Check View comment if unsure. Facebook posts and replies are
              unchanged.
            </small>
            {canSync && !desk.hosted &&
              (snapshot.linked ? (
                <div className="ci-actions">
                  <strong>Personal profile linked</strong>
                  <button
                    disabled={locked}
                    onClick={() => {
                      if (
                        confirm(
                          "Stop matching the linked profile for this team? Sync comments again after unlinking.",
                        )
                      )
                        void run("facebookUnlinkProfile", {
                          version: snapshot.version,
                        });
                    }}
                  >
                    Unlink profile
                  </button>
                </div>
              ) : (
                <form
                  className="ci-own-body"
                  autoComplete="off"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (locked) return;
                    const form = e.currentTarget;
                    const token = String(
                      new FormData(form).get("token") ?? "",
                    ).trim();
                    form.reset();
                    if (token)
                      void run("facebookLinkProfile", {
                        token,
                        version: snapshot.version,
                      });
                  }}
                >
                  <strong>Also hide my personal comments</strong>
                  <small>
                    Optional · Link one Page manager using a temporary Facebook
                    user token from the same app. The Hub verifies Page access
                    and stores a local comparison key, never the user token.
                    This applies to the whole team. It does not reconnect the
                    Page or cancel schedules.
                  </small>
                  <div className="ci-actions">
                    <input
                      type="password"
                      name="token"
                      autoComplete="off"
                      required
                      minLength={10}
                      maxLength={16384}
                      placeholder="Temporary user access token"
                      aria-label="Personal profile user token"
                      disabled={locked}
                    />
                    <button disabled={locked} type="submit">
                      Link my profile
                    </button>
                  </div>
                </form>
              ))}
            {localAdmin &&
              snapshot.manual.map(({ created, ...entry }) => {
                const key = [fb.page_id, entry.postId, entry.commentId].join(
                  ":",
                );
                return (
                  <div className="ci-actions" key={key}>
                    <small>{stamp(created)}</small>
                    <a
                      href={facebookCommentLink(key)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      View on Facebook ↗
                    </a>
                    <button
                      disabled={locked}
                      onClick={() =>
                        run("facebookOwnComment", { ...entry, hide: false })
                      }
                    >
                      Restore comment
                    </button>
                  </div>
                );
              })}
          </div>
        </details>
        {rows.length > 0 && (
          <div className="ci-authors">
            <div className="ci-actions" role="group" aria-label="Filter by comment author">
              <strong>Comment authors</strong>
              {authorViews.map((view) => (
                <button key={view} type="button" disabled={locked}
                  aria-pressed={authorView === view}
                  onClick={() => changeAuthors(view)}>
                  {view} {searched.filter((r) => authorMatches(r, view)).length}
                </button>
              ))}
            </div>
            <small>
              Use View comment before marking someone else's comment. Checks are saved
              for your account and survive a refresh. Recheck author shows comments
              that changed after your check. An available ID alone does not prove ownership.
              Changing author filters removes excluded selections.
            </small>
          </div>
        )}
        {canSync && rows.length > 0 && (
          <div className="ci-checks">
            <div>
              <strong>Page reply checks</strong>
              <small>
                Checks {new Set(batches.map((b) => b.postId)).size} synced posts
                using author, search, station, teammate and post filters. Up to 50
                visible replies per comment. Stay here until finished.
              </small>
            </div>
            <div className="ci-actions">
              {checking ? (
                <button
                  onClick={() => {
                    stop.current = true;
                    message("Stopping after this batch…");
                  }}
                >
                  Stop checks
                </button>
              ) : (
                <>
                  <select
                    disabled={locked}
                    aria-label="Reply check scope"
                    value={mode}
                    onChange={(e) => setMode(e.target.value as CheckScope)}
                  >
                    <option value="needed">Needs check</option>
                    <option value="pending">All pending</option>
                    <option value="all">Include Page replies</option>
                  </select>
                  <button
                    disabled={
                      locked || !fb.ready || fb.status === "Reconnect" || !total
                    }
                    onClick={checkReplies}
                  >
                    <CheckCircle2 size={17} />
                    Check Page replies ({total})
                  </button>
                </>
              )}
            </div>
          </div>
        )}
        {fb.status === "Reconnect" && (
          <div className="fb-warning">
            Reconnect the Page under Social accounts before syncing.
          </div>
        )}
        {!posts.length && (
          <button onClick={accounts}>Open Social accounts</button>
        )}
        {status && (
          <div role="status" className="ci-status">
            {status}
          </div>
        )}
        {error && (
          <div role="alert" className="fb-warning">
            {error}
          </div>
        )}
      </section>
      <div className="ci-metrics">
        <div className="panel">
          <small>
            <Inbox size={17} /> Pending
          </small>
          <strong>{stats.pending}</strong>
          <small>Of {scoped.filter((r) => !r.ignored).length} active comments</small>
        </div>
        <div className="panel">
          <small>
            <CheckCircle2 size={17} /> Replied
          </small>
          <strong>{stats.team + stats.pageOnly}</strong>
          <small>
            {stats.team} team · {stats.pageOnly} Page only
          </small>
        </div>
        <div className="panel">
          <small>
            <MessagesSquare size={17} /> Reply rate
          </small>
          <strong>{stats.rate == null ? "—" : stats.rate + "%"}</strong>
          <small>Known replies only</small>
        </div>
        <div className="panel">
          <small>
            <Timer size={17} /> Median response
          </small>
          <strong>{duration(stats.median)}</strong>
          <small>
            {stats.measured} confirmed Hub{" "}
            {stats.measured === 1 ? "send" : "sends"}
          </small>
        </div>
      </div>
      <section className="panel ci-list">
        {canDraft && rows.length > 0 && (
          <div className="br-toolbar">
            <div>
              <strong>Prepare replies · {eligible.length} eligible</strong>
              <small>
                Choose up to {batchLimit} comments with a recent “No reply
                found” result. Existing drafts, hidden details, shortened text
                and suspected spam are excluded.
              </small>
            </div>
            <div className="ci-actions">
              <button
                disabled={locked || nextSelection.length === selection.length}
                onClick={() => {
                  pickRows(nextSelection);
                  notify("");
                }}
              >
                {nextSelection.length > selection.length
                  ? "Select next " + (nextSelection.length - selection.length)
                  : "Select comments"}
              </button>
              {selection.length > 0 && (
                <button
                  disabled={locked}
                  className="primary"
                  onClick={() => setPreview(selection)}
                >
                  Preview drafts ({selection.length})
                </button>
              )}
            </div>
          </div>
        )}
        {batchNotice && (
          <div className="ci-status" role="status">
            {batchNotice} Nothing published.
          </div>
        )}
        {preview && (
          <ReplyBatch
            desk={desk}
            rows={preview}
            close={() => setPreview(undefined)}
            saved={onSaved}
          />
        )}
        <div className="ci-filters">
          {desk.editorialReady && !!desk.campaigns.length &&
            <select aria-label="Filter by campaign" value={campaign} disabled={checking}
              onChange={e => setCampaign(Number(e.target.value))}>
              <option value={0}>All campaigns</option>
              {desk.campaigns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>}
          <input
            disabled={checking}
            type="search"
            aria-label="Search comments and posts"
            value={query}
            onChange={(e) => search(e.target.value)}
            placeholder="Search comments and posts"
          />
          <select
            disabled={checking}
            aria-label="Filter by station"
            value={station}
            onChange={(e) => locate(e.target.value)}
          >
            <option value="*">All stations</option>
            <option value="">Unassigned station</option>
            {desk.directory.map((s) => (
              <option value={s.station} key={s.station}>
                {s.name}
              </option>
            ))}
          </select>
          <select
            disabled={checking}
            aria-label="Filter by teammate"
            value={owner}
            onChange={(e) => assignFilter(e.target.value)}
          >
            <option value="*">All teammates</option>
            <option value="mine">Assigned to me</option>
            <option value="">Needs assignment</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by post"
            disabled={!!working}
            value={post}
            onChange={(e) => pick(e.target.value)}
          >
            <option value="*">All posts</option>
            {posts.map((p) => (
              <option key={p.id} value={p.id}>
                {stamp(p.published)} · {p.text.slice(0, 60) || "No caption"}
              </option>
            ))}
          </select>
        </div>
        <div className="ci-actions" aria-label="Filter comments">
          {filters.map((f) => (
            <button
              key={f}
              aria-pressed={filter === f}
              onClick={() => choose(f)}
            >
              {f} {scoped.filter((r) => matches(r, f, now)).length}
            </button>
          ))}
        </div>
        <div className="fb-feed-top">
          <small>
            {visible.length} results · Metrics above cover all statuses within
            the author, search and dropdown filters, excluding ignored comments.
          </small>
          <div className="ci-actions">
            <select
              aria-label="Sort comments"
              value={order}
              onChange={(e) => setOrder(e.target.value)}
            >
              <option value="new">Newest first</option>
              <option value="old">Oldest first</option>
              <option value="priority">Priority first</option>
            </select>
            <button className="text" disabled={checking} onClick={clear}>
              Clear filters
            </button>
          </div>
        </div>
        <details>
          <summary>How are replies counted?</summary>
          <p>
            Needs review flags possible abuse, promotions, links and sensitive or changed
            comments. You can still open the original. Admins and reviewers can ignore
            or restore comments here for the whole team. These actions stay in the Hub.
            Ignored comments are excluded from counts and reply checks.
          </p>
          <p>
            Needs check covers pending comments with missing, incomplete or
            day-old checks. No reply found means a recent complete read found no
            visible Page reply. Facebook can hide replies. Verify before
            posting. Include Page replies rechecks all matching comments except
            recorded team replies.
          </p>
          <p>
            Priority puts pending questions and complaints first, oldest first.
            Age starts when the comment was posted. Repeat text compares longer
            comments on the same post, regardless of author.
          </p>
          <p>
            Team replies have a confirmed send or recorded link. Page only means
            a Page reply was detected separately. Open a thread to check for
            existing replies. Pending comments may already have a reply on
            Facebook. Response time uses the comment date and direct Hub receipt
            only. Topic and tone labels are estimates. Station suggestions use
            the comment first, then the post if there is no match.
          </p>
        </details>
        {pinned && (
          <p role="status">
            {match ? "Selected from Today" : "The selected comment is unavailable or outside these filters."}
            {" "}<button className="text" onClick={() => pin(undefined)}>Use normal order</button>
          </p>
        )}
        {!visible.length && (
          <div className="fb-empty">
            {rows.length
              ? authorView === "Checked by me"
                ? "No checked comments match. Choose All authors and check the original on Facebook first."
                : "No matching comments."
              : canSync
                ? "Sync comments to bring conversations into this inbox."
                : "No comments saved yet."}
          </div>
        )}
        {visible.slice(0, limit).map((r) => {
          const { key, comment, item, post: p, analysis } = r;
          const state = checkState(r, now);
          const checkText = {
            team: "Team reply recorded",
            matched: "Page reply detected",
            clear: "No reply found",
            partial: "Incomplete check · Verify on Facebook",
            unchecked: "Not checked",
            stale: "Outdated check · Recheck",
          }[state];
          return (
            <article
              key={key}
              ref={r === match ? highlighted : undefined}
              tabIndex={r === match ? -1 : undefined}
              className={
                "fb-comment" + (r === match ? " td-target" : "") + (selectedKeys.includes(key) ? " br-picked" : "")
              }
            >
              <div className="fb-post-top">
                <div className="ci-actions">
                  {canDraft && selectable(r, now) && (
                    <label className="br-select">
                      <input
                        type="checkbox"
                        aria-label={"Select comment " + comment.id}
                        checked={selectedKeys.includes(key)}
                        disabled={
                          locked ||
                          (!selectedKeys.includes(key) &&
                            selection.length >= batchLimit)
                        }
                        onChange={(e) => {
                          pickRows(
                            e.target.checked
                              ? [...selectedKeys, key]
                              : selectedKeys.filter((k) => k !== key),
                          );
                          notify("");
                        }}
                      />
                      Select
                    </label>
                  )}
                  <span className={"tag " + (r.pending ? "t0" : "t4")}>
                    {r.ignored ? "Ignored" : r.pending
                      ? "Pending"
                      : r.team
                        ? "Team replied"
                        : "Page replied"}
                  </span>
                  {r.priority && <b className="ci-concern">Priority</b>}
                  {r.unread && <b className="ci-new">New</b>}
                  {!comment.hidden && comment.text && (
                    <small
                      className={r.negative || r.complaint ? "ci-concern" : ""}
                    >
                      {analysis.tone} · {analysis.intent}
                    </small>
                  )}
                </div>
                <small>
                  {authorMatches(r, "Checked by me") && (
                    <strong className="ci-new">Checked by me · </strong>
                  )}
                  {comment.authorUnknown !== false ? "Author ID unavailable · " : "Author ID available · "}
                  {stamp(comment.created)}
                </small>
              </div>
              <p dir="auto">
                {comment.text || "No text available. Check the original."}
              </p>
              {!r.ignored && desk.editorialReady && !!desk.campaigns.length &&
                (manager || !!snapshot?.campaignLinks?.[r.key]?.length) &&
                <details className="ed-box">
                  <summary>Campaigns · {desk.campaigns.filter(c => snapshot?.campaignLinks?.[r.key]?.includes(c.id))
                    .map(c => c.name).join(", ") || "Link a campaign"}</summary>
                  {manager && <div className="ed-options">{desk.campaigns.map(c =>
                    <label key={c.id}>
                      <input type="checkbox" disabled={locked} checked={!!snapshot?.campaignLinks?.[r.key]?.includes(c.id)}
                        onChange={e => void run("facebookCampaignLink", {
                          postId: r.post.id, commentId: comment.id, synced: r.synced,
                          version: comment.assignmentVersion ?? 0, campaign: c.id,
                          campaignRevision: c.revision, linked: e.target.checked,
                        })} />
                      {c.name}
                    </label>)}</div>}
                </details>}
              {(r.reason || comment.moderation || manager) && (
                <div className="ci-moderation">
                  <div>
                    {r.reason && <strong>Needs review · {labels[r.reason]}</strong>}
                    {r.reason && <small>Owner · {members.find(m => m.id === r.owner)?.name ?? "Unassigned"} · {
                      r.reason === "private" ? "Keep personal details private. Leave this out of bulk replies."
                      : r.reason === "shortened" ? "Read the entire original before deciding."
                      : "Check the original in context, then mark reviewed or ignore."
                    }</small>}
                    {comment.moderation && (
                      <small>
                        Team decision · {comment.moderation.action} · {labels[comment.moderation.reason]} ·{" "}
                        {desk.members.find((m) => m.id === comment.moderation?.actor)?.name ?? "Team member"} ·{" "}
                        {stamp(comment.moderation.at)} · v{comment.moderation.version}
                      </small>
                    )}
                    {blocked(comment) && <small>Replies paused. Saved drafts are kept.</small>}
                    {!r.reason && !comment.moderation && manager && <small>Team inbox only · Facebook stays unchanged</small>}
                  </div>
                  {manager && (
                    <div className="ci-actions">
                      {r.reason && <button disabled={locked} onClick={() => moderate(r, "Allow")}>Mark reviewed</button>}
                      <button disabled={locked} onClick={() => moderate(r, r.ignored ? "Restore" : "Ignore")}>
                        {r.ignored ? "Restore" : "Ignore"}
                      </button>
                    </div>
                  )}
                </div>
              )}
              {authorMatches(r, "Recheck author") && (
                <small className="fb-warning">
                  The comment or author information changed. Check the original again.
                </small>
              )}
              {r.review && (
                <details className="ci-review-history">
                  <summary>
                    My author checks · {r.review.history[0].action} · {stamp(r.review.history[0].at)}
                  </summary>
                  <small>Private to your account · Latest 10 changes, newest first</small>
                  <ol>
                    {r.review.history.map((event, index) => (
                      <li key={index}>{event.action} · {stamp(event.at)}</li>
                    ))}
                  </ol>
                </details>
              )}
              {r.pending && (
                <small className="ci-age">
                  Waiting{" "}
                  {duration(Math.max(0, now - Date.parse(comment.created)))} ·{" "}
                  {checkText}
                  {comment.replyCheck &&
                    " · " + stamp(comment.replyCheck.checked)}
                </small>
              )}
              {r.pageOnly && (
                <small className="ci-age">
                  Page reply detected · {stamp(comment.replyCheck!.checked)} ·
                  Check the thread before following up.
                </small>
              )}
              {r.repeat && (
                <small className="fb-warning">
                  Repeat text on this post. Check both threads before replying.
                  Different people may have made the same request.
                </small>
              )}
              {matches(r, "Flagged") && (
                <small className="fb-warning">
                  {comment.hidden
                    ? "Private details hidden."
                    : comment.truncated
                      ? "Text shortened. Check the original."
                      : "Possible spam. Avoid unknown links."}
                </small>
              )}
              {analysis.evidence && (
                <small className="fb-warning">
                  Check the source before repeating or disputing this claim.
                </small>
              )}
              {item?.facebook_delivery === "Unconfirmed" && (
                <small className="fb-warning">
                  Unconfirmed delivery. Verify on Facebook before replying.
                </small>
              )}
              {item && item.incoming !== comment.text && (
                <small className="fb-warning">
                  The original has changed. Check it before using the saved
                  reply.
                </small>
              )}
              {r.changed && (
                <small className="fb-warning">{r.stationHint}</small>
              )}
              <div className="ci-parent">
                <small>
                  {r.keys.map((k) => names.get(k)).join(" · ") ||
                    "Unassigned station"}{" "}
                  · {r.basis} · Synced {stamp(r.synced)}
                </small>
                <a target="_blank" rel="noreferrer" href={p.link}>
                  {p.text.slice(0, 124) || "View post"}
                  {p.text.length > 124 ? "…" : ""} <ExternalLink size={13} />
                </a>
              </div>
              <div className="fb-feed-top">
                {manager && !r.ignored ? (
                  <label className="ci-assign">
                    Assign to
                    <select
                      aria-label={"Assign comment " + comment.id}
                      disabled={locked}
                      value={comment.assignee ?? ""}
                      onChange={(e) =>
                        run("facebookAssignComment", {
                          postId: p.id,
                          commentId: comment.id,
                          synced: r.synced,
                          version: comment.assignmentVersion ?? 0,
                          assignee: e.target.value
                            ? Number(e.target.value)
                            : null,
                        })
                      }
                    >
                      <option value="">Unassigned</option>
                      {comment.assignee && !r.owner && (
                        <option disabled value={comment.assignee}>
                          Reassign
                        </option>
                      )}
                      {members.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <small>
                    {r.owner
                      ? "Assigned to " +
                        members.find((m) => m.id === r.owner)?.name
                      : "Unassigned"}
                  </small>
                )}
                <div className="ci-actions">
                  <a
                    href={facebookCommentLink(key)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    View comment <ExternalLink size={13} />
                  </a>
                  {local && !comment.hidden && !comment.truncated && comment.text.trim() && (
                  <button
                    type="button"
                    disabled={locked}
                    aria-pressed={authorMatches(r, "Checked by me")}
                    onClick={() => toggleAuthor(r)}
                  >
                    {authorMatches(r, "Checked by me")
                      ? "Undo author check" : "Checked · not mine"}
                  </button>
                  )}
                  {localAdmin && !r.ignored && (
                    <button
                      disabled={locked}
                      onClick={() => {
                        if (
                          !confirm(
                            "Hide this as your own comment for the whole team? It stays on Facebook. Unsent replies are paused and must be reviewed again after restoring.",
                          )
                        )
                          return;
                        pickRows((previous) =>
                          previous.filter((k) => k !== key),
                        );
                        void run("facebookOwnComment", {
                          postId: p.id,
                          commentId: comment.id,
                          synced: r.synced,
                          version: comment.assignmentVersion ?? 0,
                          hide: true,
                        });
                      }}
                    >
                      Hide as mine
                    </button>
                  )}
                  <button
                    disabled={locked}
                    onClick={() => thread({ id: p.id, key })}
                  >
                    Open thread
                  </button>
                  {item ? (
                    <button disabled={locked} onClick={() => open(item)}>
                      Open reply · {item.state}
                    </button>
                  ) : (
                    !blocked(comment) && comment.text && !privateReply(comment.text) &&
                    !comment.hidden &&
                    desk.me.role !== "Viewer" && (
                      <button disabled={locked} onClick={() => draft(r)}>
                        <PenLine size={15} />
                        {r.pageOnly ? "Draft follow-up" : "Draft reply"}
                      </button>
                    )
                  )}
                </div>
              </div>
            </article>
          );
        })}
        {visible.length > limit && (
          <button onClick={() => more(limit + 15)}>
            Show more ({visible.length - limit} remaining)
          </button>
        )}
      </section>
      {canDraft && selection.length > 0 && (
        <div className="br-selected">
          <strong>
            {selection.length} selected
            {hiddenCount ? " · " + hiddenCount + " outside current view" : ""}
          </strong>
          <div className="ci-actions">
            <button disabled={locked} onClick={() => pickRows([])}>
              Clear selection
            </button>
            <button
              className="primary"
              disabled={locked}
              onClick={() => setPreview(selection)}
            >
              Review selected ({selection.length})
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
