"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ExternalLink, RefreshCw, PenLine } from "lucide-react";
import { ignored, blocked, labels, privateReply, reviewReason } from "../lib/moderation.mjs";
import { attribution } from "../lib/analytics";
import { replyStations, spam as isSpam } from "../lib/inbox";
import { analyzeComment } from "../lib/assistant";
import {
  facebookCommentLink,
  type CommentThread,
  type Desk,
  type Draft,
  type FacebookPost,
  type Item,
} from "../lib/desk";

export type InboxProps = {
  desk: Desk;
  canSync: boolean;
  busy: boolean;
  checkReply: (
    postId: string,
    commentId: string,
    synced: string,
  ) => Promise<string | undefined>;
  syncComments: (id: string) => Promise<string | undefined>;
  compose: (draft: Draft) => void;
  open: (item: Item) => void;
};

const format = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});
function stamp(iso: string) {
  return format.format(new Date(iso)) + " IST";
}
const filters = [
  "All",
  "Needs review",
  "Ignored",
  "Pending",
  "Replied",
  "Page replies",
  "Questions",
  "Check source",
  "Flagged",
] as const;
type Filter = (typeof filters)[number];

export function FacebookInbox({
  desk,
  post,
  posts,
  busy,
  canSync,
  syncComments,
  checkReply,
  compose,
  open,
  select,
  origin,
}: InboxProps & {
  origin?: string;
  post: FacebookPost;
  posts: FacebookPost[];
  select: (id: string) => void;
}) {
  const fb = desk.facebook;
  const [thread, setThread] = useState<CommentThread | null>();
  const [loadError, setLoadError] = useState(false);
  const [checking, setChecking] = useState("");
  const [failed, setFailed] = useState<{ id: string; message: string }>();
  const [syncError, setSyncError] = useState("");
  const [running, setRunning] = useState(false);
  const [retry, setRetry] = useState(0);
  const [query, search] = useState("");
  const [filter, choose] = useState<Filter>("All");
  const [batch, setBatch] = useState(false);
  const [progress, setProgress] = useState("");
  const [reading, setReading] = useState("");
  const [preview, setPreview] = useState<{ id: string; messages: string[] }>();
  const active = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      active.current?.abort();
    },
    [],
  );
  useEffect(() => {
    setPreview(undefined);
  }, [thread?.synced]);
  const locked = !!checking || !!reading || batch || running;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: "start" });
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    async function load() {
      try {
        const params = new URLSearchParams({
          facebookThread: post.id,
          revision: String(fb.revision),
        });
        const response = await fetch("/api/hub?" + params, {
          signal,
          cache: "no-store",
        });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!signal.aborted) {
          setThread(data.thread);
          if (origin && data.thread?.comments.some((c: CommentThread["comments"][number]) =>
            origin === [fb.page_id, post.id, c.id].join(":") && ignored(c))) choose("Ignored");
          setLoadError(false);
        }
      } catch {
        if (!signal.aborted) setLoadError(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [post.id, fb, retry]);

  async function readPage(
    fields: Record<string, unknown>,
    signal: AbortSignal,
  ) {
    const response = await fetch("/api/hub", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal,
      body: JSON.stringify({
        ...fields,
        pageId: fb.page_id,
        revision: fb.revision,
        postId: post.id,
        synced: thread?.synced,
      }),
    });
    const result = await response.json();
    if (!response.ok || result.connectionError)
      throw Error(
        result.error || result.connectionError || "Refresh the workspace.",
      );
    return result;
  }

  async function checkAll() {
    if (!thread || locked || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBatch(true);
    setFailed(undefined);
    setPreview(undefined);
    setSyncError("");
    const ids = thread.comments.filter((c) => !ignored(c)).map((c) => c.id);
    let checked = 0,
      done = 0;
    try {
      for (; done < ids.length && !controller.signal.aborted;) {
        setProgress(`Checking Page replies · ${done} of ${ids.length}`);
        const commentIds = ids.slice(done, done + 4);
        const result = await readPage(
          { action: "facebookCheckBatch", commentIds },
          controller.signal,
        );
        checked += result.checked;
        done += commentIds.length;
        if (!result.checked) break;
      }
      setProgress(
        `Checked ${checked} of ${ids.length} comments.` +
          (checked < ids.length
            ? " Other results may be older. Check those comments individually."
            : ""),
      );
    } catch (e) {
      setProgress(
        (controller.signal.aborted
          ? "Stopped."
          : e instanceof Error
            ? e.message
            : "Could not finish checking replies.") +
          ` Checked ${checked} of ${ids.length}. Refresh to see saved results.`,
      );
    } finally {
      active.current = null;
      setBatch(false);
      setRetry((value) => value + 1);
    }
  }

  async function showReplies(id: string) {
    if (locked || active.current) return;
    setPreview(undefined);
    if (preview?.id === id) return;
    const controller = new AbortController();
    active.current = controller;
    setReading(id);
    setFailed(undefined);
    try {
      const result = await readPage(
        { action: "facebookReadReplies", commentId: id },
        controller.signal,
      );
      if (!controller.signal.aborted)
        setPreview({ id, messages: result.messages });
    } catch (e) {
      setFailed({
        id,
        message:
          e instanceof Error
            ? e.message
            : "Open View comment to read the thread.",
      });
    } finally {
      active.current = null;
      setReading("");
    }
  }

  useEffect(() => {
    if (origin && thread) {
      const el=document.getElementById("fb-comment-"+origin);
      el?.focus({preventScroll:true});
      el?.scrollIntoView({block:"center"});
    }
  },[origin,thread?.synced]);

  const linked = new Map(
    desk.items
      .filter((i) => i.facebook_comment)
      .map((i) => [i.facebook_comment, i]),
  );
  const postMatch = attribution(post, fb.page_id!, desk.items, desk.directory);
  const rows = (thread?.comments ?? []).map((comment) => {
    const key = [fb.page_id, post.id, comment.id].join(":");
    const item = linked.get(key);
    const analysis = analyzeComment(comment.text, post.text);
    const spam = isSpam(comment.text);
    const question = analysis.question;
    return {
      comment,
      key,
      item,
      analysis,
      reason: reviewReason(comment, thread?.comments),
      spam,
      question,
      pageReply: comment.replyCheck?.found === true,
      replied: item?.state === "Shared",
    };
  });
  const activeRows = rows.filter((r) => !ignored(r.comment));
  const pending = activeRows.filter((r) => !r.replied && !r.pageReply).length;
  const recorded = activeRows.filter((r) => r.replied).length;
  const pageOnly = activeRows.length - pending - recorded;
  const needle = query.trim().normalize().toLowerCase();
  const visible = rows.filter(
    (r) =>
      r.comment.text.normalize().toLowerCase().includes(needle) &&
      (filter === "Ignored" ? ignored(r.comment) : !ignored(r.comment) && (
        filter === "All" ||
        (filter === "Needs review" && !!r.reason) ||
        (filter === "Pending" && !r.replied && !r.pageReply) ||
        (filter === "Page replies" && r.pageReply) ||
        (filter === "Check source" && r.analysis.evidence) ||
        (filter === "Replied" && r.replied) ||
        (filter === "Questions" && r.question) ||
        (filter === "Flagged" && (r.spam || r.comment.hidden)))),
  );
  return (
    <section
      className="panel fb-feed fb-inbox"
      aria-label="Facebook comments inbox"
    >
      <div className="fb-feed-top">
        <h2 tabIndex={-1} ref={heading}>
          Comments inbox
        </h2>
        <button disabled={locked} onClick={() => select("")}>
          <ArrowLeft size={17} /> {origin ? "All comments" : "Back to feed"}
        </button>
      </div>
      <div className="fb-thread">
        <label>
          Facebook post
          <select
            disabled={locked}
            value={post.id}
            onChange={(e) => select(e.target.value)}
          >
            {posts.map((p, i) => (
              <option key={p.id} value={p.id}>
                {i + 1}. {stamp(p.published)} ·{" "}
                {p.text.slice(0, 72) || "No caption"}
              </option>
            ))}
          </select>
        </label>
        <div className="fb-feed-top">
          <a href={post.link} target="_blank" rel="noreferrer">
            View post <ExternalLink size={14} />
          </a>
          <small>
            {thread
              ? "Comments synced · " + stamp(thread.synced)
              : thread === null
                ? "No saved comments yet"
                : ""}
          </small>
          {canSync && (
            <button
              className="primary"
              disabled={
                busy || locked || !fb.ready || fb.status === "Reconnect"
              }
              onClick={async () => {
                setFailed(undefined);
                setSyncError("");
                setProgress("");
                setPreview(undefined);
                setRunning(true);
                try {
                  setSyncError((await syncComments(post.id)) || "");
                } finally {
                  setRunning(false);
                }
              }}
            >
              <RefreshCw size={17} />
              {running ? "Syncing…" : "Sync comments"}
            </button>
          )}
        </div>
        {canSync && thread && activeRows.length > 0 && (
          <div className="fb-feed-top">
            {batch ? (
              <button onClick={() => active.current?.abort()}>
                Stop checking
              </button>
            ) : (
              <button
                disabled={
                  busy || locked || !fb.ready || fb.status === "Reconnect"
                }
                onClick={checkAll}
              >
                <RefreshCw size={16} /> Check all Page replies (
                {activeRows.length})
              </button>
            )}
            <small role="status">
              {progress ||
                "Checks active comments on this post. Nothing is sent."}
            </small>
          </div>
        )}
        <small>
          Local admins can import up to 50 recent top-level comments for the
          whole team. Replied means a confirmed send or a recorded link. Check
          Page reply looks at up to 50 visible replies on one comment. A match
          is separate from team approval. Verify on Facebook before posting.
        </small>
        {fb.status === "Reconnect" && (
          <p className="fb-warning">Reconnect by Page ID to sync again.</p>
        )}
      </div>
      {syncError && (
        <p role="alert" className="fb-warning">
          {syncError} Saved comments are unchanged.
        </p>
      )}
      {loadError ? (
        <div role="alert" className="row">
          Could not load comments. Refresh the workspace or try again.
          <button onClick={() => setRetry(retry + 1)}>Retry</button>
        </div>
      ) : thread === undefined ? (
        <small role="status">Loading saved comments…</small>
      ) : !thread ? (
        <div className="fb-empty">
          {canSync
            ? "Select Sync comments to import this post’s comments."
            : "A local admin can sync this post’s comments."}
        </div>
      ) : !rows.length ? (
        <div className="fb-empty">
          Facebook returned no top-level comments for this post.
        </div>
      ) : (
        <>
          <div className="fb-tools">
            <input
              type="search"
              placeholder="Search comments"
              aria-label="Search comments"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <select
              aria-label="Filter comments"
              value={filter}
              onChange={(e) => choose(e.target.value as Filter)}
            >
              {filters.map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
            <small role="status">
              {visible.length} of {rows.length} · {pending} pending · {recorded}{" "}
              replied{pageOnly > 0 && " · " + pageOnly + " Page only"}
            </small>
          </div>
          {!visible.length && (
            <div className="fb-empty">
              No matching comments.
              <button
                onClick={() => {
                  choose("All");
                  search("");
                }}
              >
                Clear filters
              </button>
            </div>
          )}
          {visible.map(
            ({ key, comment, item, analysis, spam, replied, pageReply, reason }) => (
              <article key={key} id={"fb-comment-"+key} tabIndex={-1} className="fb-comment">
                <div className="fb-post-top">
                  <span
                    className={"tag " + (replied || pageReply ? "t4" : "t0")}
                  >
                    {ignored(comment) ? "Ignored" : replied
                      ? "Replied"
                      : pageReply
                        ? "Page replied"
                        : "Pending"}
                  </span>
                  <time dateTime={comment.created}>
                    {stamp(comment.created)}
                  </time>
                  <a
                    href={facebookCommentLink(key)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    View comment <ExternalLink size={14} />
                  </a>
                </div>
                <small>
                  {comment.authorUnknown !== false
                    ? "Author ID unavailable. Check the original before replying."
                    : "Author ID available. Check the original if unsure."}
                </small>
                <p dir="auto">
                  {comment.text ||
                    "No text available. Check the original on Facebook."}
                </p>
                {(reason || ignored(comment)) && (
                  <small className="fb-warning">
                    {reason ? "Needs review · " + labels[reason] : "Ignored by the team"}
                    {blocked(comment) && " · Replies paused."} Manage in Comments.
                  </small>
                )}
                {comment.hidden && (
                  <small className="fb-warning">
                    Possible personal details hidden before saving. Avoid
                    quoting private information.
                  </small>
                )}
                {comment.truncated && (
                  <small>
                    Long comment shortened. Read the full text on Facebook.
                  </small>
                )}
                {spam && (
                  <small className="fb-warning">
                    Possible spam. Review the original before engaging. Avoid
                    unknown links.
                  </small>
                )}
                {analysis.evidence && (
                  <small className="fb-warning">
                    Check the source before repeating or disputing this claim.
                  </small>
                )}
                {analysis.multiple && (
                  <small>
                    Several questions or topics detected. Review each point.
                  </small>
                )}
                {item && item.incoming !== comment.text && (
                  <small className="fb-warning">
                    The comment has changed since this draft was saved. Check
                    the original.
                  </small>
                )}
                {!ignored(comment) && (canSync || comment.replyCheck) && (
                  <div className="fb-feed-top">
                    <small role="status">
                      {comment.replyCheck ? (
                        <>
                          {pageReply
                            ? "Page ID matched a reply"
                            : comment.replyCheck.complete === true
                              ? "No Page reply found in visible replies"
                              : "Incomplete or older check. Verify on Facebook."}
                          {" · "}
                          {stamp(comment.replyCheck.checked)}
                        </>
                      ) : (
                        "Already answered on Facebook?"
                      )}
                    </small>
                    {canSync && (
                      <button
                        className="text"
                        disabled={
                          busy ||
                          locked ||
                          !fb.ready ||
                          fb.status === "Reconnect"
                        }
                        onClick={async () => {
                          setPreview(undefined);
                          setChecking(comment.id);
                          setFailed(undefined);
                          try {
                            const message = await checkReply(
                              post.id,
                              comment.id,
                              thread.synced,
                            );
                            if (message) setFailed({ id: comment.id, message });
                          } finally {
                            setChecking("");
                          }
                        }}
                      >
                        {checking === comment.id
                          ? "Checking…"
                          : comment.replyCheck
                            ? "Recheck Page reply"
                            : "Check Page reply"}
                      </button>
                    )}
                  </div>
                )}
                {!ignored(comment) && canSync && pageReply && (
                  <div className="fb-reply-preview">
                    <button
                      disabled={
                        busy || locked || !fb.ready || fb.status === "Reconnect"
                      }
                      aria-expanded={preview?.id === comment.id}
                      onClick={() => showReplies(comment.id)}
                    >
                      {reading === comment.id
                        ? "Loading…"
                        : preview?.id === comment.id
                          ? "Hide Page replies"
                          : "Read Page replies"}
                    </button>
                    {preview?.id === comment.id && (
                      <div>
                        <small>
                          Public replies from {fb.name} · up to 50 replies
                          checked · text not saved
                        </small>
                        {preview.messages.length ? (
                          preview.messages.map((text, i) => (
                            <p key={i} dir="auto">
                              {text}
                            </p>
                          ))
                        ) : (
                          <p>
                            No public reply text available. Select View comment
                            to verify.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}
                {item?.facebook_delivery === "Unconfirmed" && (
                  <small className="fb-warning">
                    Delivery unconfirmed. Check Facebook before replying.
                  </small>
                )}
                {failed?.id === comment.id && (
                  <small role="alert" className="fb-warning">
                    {failed.message}
                  </small>
                )}
                <div className="fb-feed-top">
                  <small>
                    {comment.text && !comment.hidden && (
                      <>
                        Likely tone · {analysis.tone} / {analysis.intent}
                      </>
                    )}
                    {item && (
                      <strong>
                        {" "}
                        · {item.writer} · {item.state}
                      </strong>
                    )}
                  </small>
                  {item ? (
                    <button
                      disabled={busy || locked}
                      onClick={() => open(item)}
                    >
                      Open reply
                    </button>
                  ) : (
                    !blocked(comment) && !comment.hidden && comment.text && !privateReply(comment.text) &&
                    desk.me.role !== "Viewer" && (
                      <button
                        disabled={busy || locked}
                        onClick={() => {
                          if (
                            pageReply &&
                            !confirm(
                              "A Page reply was detected. Start a follow-up draft after checking the conversation?",
                            )
                          )
                            return;
                          const { keys } = replyStations(comment.text, postMatch, desk.directory, attribution);
                          compose({
                            kind: "Reply",
                            platform: "Facebook",
                            station: keys.length === 1 ? keys[0] : "",
                            title: "Facebook reply · " + stamp(comment.created),
                            incoming: comment.text,
                            body:
                              pageReply || spam || comment.truncated
                                ? ""
                                : analysis.reply,
                            category: "Feedback",
                            source: "",
                            facebook_comment: key,
                          });
                        }}
                      >
                        <PenLine size={16} />{" "}
                        {pageReply ? "Draft follow-up" : "Draft reply"}
                      </button>
                    )
                  )}
                </div>
                {!item &&
                  !pageReply && !blocked(comment) && !comment.hidden &&
                  comment.text &&
                  !spam &&
                  !comment.truncated && (
                    <details>
                      <summary>Suggested Hindi reply</summary>
                      <p lang="hi">{analysis.reply}</p>
                    </details>
                  )}
              </article>
            ),
          )}
        </>
      )}
    </section>
  );
}
