"use client";

import { useEffect, useState } from "react";
import {
  ExternalLink,
  RefreshCw,
  ThumbsUp,
  MessageCircle,
  Share2,
  ImageOff,
  Newspaper,
} from "lucide-react";
import type { FacebookPost } from "../lib/desk";
import { FacebookInbox, type InboxProps } from "./facebook-inbox";

const format = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});
function stamp(value: string) {
  return <time dateTime={value}>{format.format(new Date(value))} IST</time>;
}

function PublishedPost({
  post,
  inbox,
}: {
  post: FacebookPost;
  inbox: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const [expanded, expand] = useState(false);
  const long = post.text.length > 300 || post.text.split("\n").length > 5;
  const metrics = [
    ["Reactions", ThumbsUp, post.reactions],
    ["Comments", MessageCircle, post.comments],
    ["Shares", Share2, post.shares],
  ] as const;
  return (
    <article className="fb-post">
      <div className="fb-post-top">
        {stamp(post.published)}
        <a href={post.link} target="_blank" rel="noopener noreferrer">
          View on Facebook <ExternalLink size={15} />
        </a>
      </div>
      {post.photo &&
        (failed ? (
          <small className="fb-no-image">
            <ImageOff size={17} /> Preview unavailable. Open the original or
            sync again.
          </small>
        ) : (
          <img
            src={post.photo}
            loading="lazy"
            referrerPolicy="no-referrer"
            alt="Facebook post attachment"
            onError={() => setFailed(true)}
          />
        ))}
      <div>
        {post.text ? (
          <p dir="auto" className={long && !expanded ? "fb-clamp" : ""}>
            {post.text}
          </p>
        ) : (
          <small>Post without a caption</small>
        )}
        {long && (
          <button
            className="text"
            aria-expanded={expanded}
            onClick={() => expand(!expanded)}
          >
            {expanded ? "Show less" : "Read more"}
          </button>
        )}
      </div>
      <dl>
        {metrics.map(([label, Icon, count]) => (
          <div key={label}>
            <dt>
              <Icon size={16} />
              {label}
            </dt>
            <dd>{count === null ? "—" : count.toLocaleString("en-IN")}</dd>
          </div>
        ))}
      </dl>
      <button onClick={inbox}>
        <MessageCircle size={16} /> View comments
      </button>
    </article>
  );
}

export function FacebookFeed({
  comments,
  sync,
  ...inbox
}: InboxProps & {
  comments: () => void;
  sync: () => Promise<unknown>;
}) {
  const { desk, canSync, busy } = inbox;
  const fb = desk.facebook;
  const [selected, select] = useState("");
  const [posts, setPosts] = useState<FacebookPost[] | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [running, setRunning] = useState(false);
  const [query, search] = useState("");
  const [photos, filter] = useState(false);
  const [limit, show] = useState(6);
  useEffect(() => {
    if (!fb.synced) return;
    const controller = new AbortController();
    const signal = controller.signal;
    async function load() {
      try {
        const response = await fetch("/api/hub?facebookFeed=" + fb.revision, {
          cache: "no-store",
          signal,
        });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!signal.aborted) setPosts(data.posts);
      } catch {
        if (!signal.aborted)
          setError(
            "Could not load saved posts. Refresh the workspace or try again.",
          );
      }
    }
    void load();
    return () => controller.abort();
  }, [fb.synced, fb.revision, retry]);
  const needle = query.trim().normalize().toLowerCase();
  const visible = (posts ?? []).filter(
    (p) =>
      (!photos || p.photo) && p.text.normalize().toLowerCase().includes(needle),
  );
  const reconnect = fb.status === "Reconnect";
  const unavailable = (["reactions", "comments", "shares"] as const).filter(
    (key) => posts?.length && posts.every((post) => post[key] === null),
  );
  const current = posts?.find((p) => p.id === selected);
  if (current && posts)
    return (
      <FacebookInbox
        key={current.id}
        {...inbox}
        posts={posts}
        post={current}
        select={select}
      />
    );
  return (
    <section className="panel fb-feed" aria-label="Facebook feed">
      <div className="fb-feed-top">
        <div>
          <h2>Facebook feed</h2>
          <small>Last sync · {fb.synced ? stamp(fb.synced) : "Never"}</small>
        </div>
        {posts?.length ? (
          <button
            disabled={busy || running}
            onClick={comments}
          >
            <MessageCircle size={17} /> Comments inbox
          </button>
        ) : null}
        {canSync && (
          <button
            className="primary"
            disabled={busy || running || reconnect || !fb.ready}
            onClick={async () => {
              setRunning(true);
              try {
                await sync();
              } finally {
                setRunning(false);
              }
            }}
          >
            <RefreshCw />
            {running ? "Syncing…" : "Sync now"}
          </button>
        )}
      </div>
      {(reconnect || fb.sync_notice || fb.status === "Check failed") && (
        <p role="alert" className="fb-warning">
          {reconnect
            ? "Facebook access needs renewal. An admin can reconnect by Page ID."
            : fb.status === "Check failed"
              ? "Access check failed. Try Check access again."
              : fb.sync_notice}
          {fb.synced && " Showing posts from the last successful sync."}
        </p>
      )}
      {!fb.synced ? (
        <div className="fb-empty">
          <Newspaper size={26} />
          <strong>No posts synced yet</strong>
          <small>
            {canSync
              ? "Select Sync now to read up to 25 published posts from this Page."
              : "A local admin can sync up to 25 published posts for the team."}
          </small>
        </div>
      ) : error ? (
        <div className="row" role="alert">
          {error}
          <button
            onClick={() => {
              setError("");
              setRetry(retry + 1);
            }}
          >
            Retry
          </button>
        </div>
      ) : !posts ? (
        <small role="status">Loading saved posts…</small>
      ) : !posts.length ? (
        <p>Facebook returned no published posts for this Page.</p>
      ) : (
        <>
          {unavailable.length > 0 && (
            <small role="status">
              Counts unavailable for this feed · {unavailable.join(", ")}. A
              dash means no count was returned.
            </small>
          )}
          <div className="fb-tools">
            <input
              type="search"
              placeholder="Search captions"
              aria-label="Search captions"
              value={query}
              onChange={(e) => {
                search(e.target.value);
                show(6);
              }}
            />
            <button
              aria-pressed={photos}
              onClick={() => {
                filter(!photos);
                show(6);
              }}
            >
              With images
            </button>
            <small role="status">
              {visible.length} of {posts.length} posts
            </small>
          </div>
          {visible.length === 0 ? (
            <div className="fb-empty">
              No matching posts.
              <button
                onClick={() => {
                  search("");
                  filter(false);
                }}
              >
                Clear filters
              </button>
            </div>
          ) : (
            <div className="fb-cards">
              {visible.slice(0, limit).map((post) => (
                <PublishedPost
                  key={post.id}
                  post={post}
                  inbox={() => select(post.id)}
                />
              ))}
            </div>
          )}
          {visible.length > limit && (
            <button onClick={() => show(limit + 6)}>Show more posts</button>
          )}
          <small>
            Each sync replaces this view with up to 25 published posts. A dash
            means Facebook did not provide the count. Image previews load from
            Meta.
          </small>
        </>
      )}
    </section>
  );
}
