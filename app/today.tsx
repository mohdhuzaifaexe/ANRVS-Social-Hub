"use client";
import { useEffect, useMemo, useState } from "react";
import { ArrowRight, CalendarClock, ClipboardCheck, Lightbulb, MessagesSquare } from "lucide-react";
import type { Desk, Draft } from "../lib/desk";
import type { Snapshot } from "../lib/inbox";
import type { AnalyticsSnapshot } from "../lib/analytics";
import { dayLabel } from "../lib/calendar";
import { todayBoard, type Task, type Target } from "../lib/today";

type Open = (target: Target) => void;
type Saved = {
  desk: Desk;
  inbox: Snapshot | null;
  analytics: AnalyticsSnapshot | null;
  failed: boolean;
};
function Queue({
  index,
  title,
  items,
  empty,
  open,
}: {
  index: number;
  title: string;
  items: Task[];
  empty: string;
  open: Open;
}) {
  const [limit, more] = useState(2);
  const Icon = [MessagesSquare, CalendarClock, ClipboardCheck][index - 1];
  return (
    <section className="td-card" aria-label={title}>
      <h3>
        <Icon size={19} />
        {title}
        <span>{items.length}</span>
      </h3>
      {!items.length && <p className="td-empty">{empty}</p>}
      {items.slice(0, limit).map((t) => (
        <button className="td-task" key={t.id} onClick={() => open(t.target)}>
          <span>
            <strong>{t.title}</strong>
            <small>{t.why}</small>
          </span>
          <span>
            {t.target.kind === "comment"
              ? "Comment"
              : t.target.kind === "review"
                ? "Review"
                : "Record"}
            <ArrowRight size={15} />
          </span>
        </button>
      ))}
      {items.length > 2 && (
        <button
          className="text td-more"
          onClick={() => more(limit >= items.length ? 2 : limit + 5)}
        >
          {limit >= items.length ? "Show fewer" : "Show more (" + (items.length - limit) + ")"}
        </button>
      )}
    </section>
  );
}

export function Today({
  desk,
  day,
  open,
  compose,
}: {
  desk: Desk;
  day: string;
  open: Open;
  compose: (d: Draft) => void;
}) {
  const [saved, store] = useState<Saved>();
  const [station, choose] = useState("");
  const fb = desk.facebook;
  useEffect(() => {
    if (!fb.page_id) return;
    const c = new AbortController();
    async function read(name: string) {
      const res = await fetch("/api/hub?" + name + "=" + fb.revision, {
        cache: "no-store",
        signal: c.signal,
      });
      if (!res.ok) throw Error();
      return res.json();
    }
    Promise.allSettled([
      fb.synced ? read("facebookInbox") : Promise.resolve(null),
      read("facebookAnalytics"),
    ]).then(([feed, report]) => {
      if (!c.signal.aborted)
        store({
          desk,
          inbox: feed.status === "fulfilled" ? feed.value : null,
          analytics: report.status === "fulfilled" ? report.value.report : null,
          failed: feed.status === "rejected" || report.status === "rejected",
        });
    });
    return () => c.abort();
  }, [desk, fb]);
  const data = saved?.desk === desk ? saved : null;
  const waiting = !!fb.page_id && !data;
  const feed = data?.inbox;
  const threads = feed ? Object.values(feed.threads) : [];
  const board = useMemo(
    () => todayBoard(desk, data?.inbox ?? null, data?.analytics ?? null, day),
    [desk, data, day],
  );
  const list = board.questions;
  const pos = Math.max(
    0,
    list.findIndex((x) => x.station.station === station),
  );
  const pick = list[pos];
  const scope = waiting
    ? "Reading saved data…"
    : data?.failed
      ? "Some data could not be read. Refresh the workspace."
      : !feed
        ? "No saved inbox."
        : threads.length +
          " of " +
          feed.posts.length +
          " threads saved" +
          (threads.length < feed.posts.length || threads.some((t) => t.atLimit)
            ? " · Partial coverage"
            : "");
  const ready = !waiting && !data?.failed;
  return (
    <section className="td-board" aria-label="Today" aria-busy={waiting}>
      <div className="td-head">
        <h2>
          Today <small>{dayLabel(day)} IST</small>
        </h2>
        <small role="status">{scope}</small>
      </div>
      <div className="td-grid" key={day}>
        <Queue
          index={1}
          title="Sensitive comments & corrections"
          open={open}
          items={board.urgent}
          empty={
            waiting
              ? "Checking saved comments…"
              : feed && threads.length
                ? "No flagged comments or linked corrections in this snapshot."
                : "No linked corrections. Comment coverage unavailable."
          }
        />
        <Queue
          index={2}
          title="Follow-ups & railway responses"
          open={open}
          items={board.follow}
          empty="No due follow-ups or open railway responses."
        />
        <Queue
          index={3}
          title="Oldest reviews"
          open={open}
          items={board.reviews}
          empty={waiting ? "Checking saved reviews…" : "No visible items waiting for review."}
        />
        <section className="td-card td-idea" aria-label="Station question">
          <h3>
            <Lightbulb size={19} />
            Station question
          </h3>
          {!ready ? (
            <p className="td-empty">
              {waiting
                ? "Checking recent topics…"
                : "Refresh to check recent topics before drafting."}
            </p>
          ) : !pick ? (
            <p className="td-empty">
              {desk.directory.length
                ? "All station questions have recent or open work. Check for new evidence."
                : "No stations available."}
            </p>
          ) : (
            <>
              <strong>{pick.station.name}</strong>
              <small>
                {pick.count} shared {pick.count === 1 ? "post" : "posts"} in 28 days ·{" "}
                {data?.analytics || feed ? "Saved data only" : "Hub only"}
                {pick.proof ? " · New reviewed source" : ""}
              </small>
              <p lang="hi">{pick.question}</p>
              <div className="td-actions">
                {desk.me.role !== "Viewer" && (
                  <button className="primary" onClick={() => compose(pick.draft)}>
                    Use idea
                  </button>
                )}
                <button
                  onClick={() =>
                    open({
                      kind: "station",
                      station: pick.station.station,
                      topic: pick.proof?.topic,
                    })
                  }
                >
                  {pick.proof ? "View evidence" : "Open station"}
                </button>
                {list.length > 1 && (
                  <button
                    className="text"
                    onClick={() => choose(list[(pos + 1) % list.length].station.station)}
                  >
                    Next station <ArrowRight size={15} />
                  </button>
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </section>
  );
}
