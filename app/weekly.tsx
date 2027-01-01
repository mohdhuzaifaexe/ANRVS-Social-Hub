"use client";
import { useEffect, useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  CalendarDays,
  MessagesSquare,
  FileCheck2,
  BarChart3,
} from "lucide-react";
import { type AnalyticsSnapshot, projects } from "../lib/analytics";
import type { Desk } from "../lib/desk";
import { duration, type Snapshot } from "../lib/inbox";
import { dayLabel, indiaDay, plusDays } from "../lib/calendar";
import { previousWeek, weekly, weeklyCSV, weekWindow, type Weekly } from "../lib/weekly";

type Props = {
  desk: Desk;
  report: AnalyticsSnapshot | null;
  now: number;
  station: string;
  project: string;
  filter: (s: string) => void;
  choose: (s: string) => void;
};
const num = (n: number | null) => (n == null ? "—" : n.toLocaleString("en-IN"));
const stamp = (s?: string | null) =>
  s
    ? new Date(s).toLocaleString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZone: "Asia/Kolkata",
      }) + " IST"
    : "Unavailable";

function Metrics({ list }: { list: Weekly["social"] }) {
  return (
    <dl className="wk-stats">
      {list.map((m) => (
        <div key={m.label}>
          <dt>{m.label}</dt>
          <dd>{m.unit === "ms" ? duration(m.value) : num(m.value)}</dd>
        </div>
      ))}
    </dl>
  );
}
function download(w: Weekly) {
  const blob = new Blob([weeklyCSV(w)], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "ANRVS-Weekly-" + w.from + ".csv";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
export function WeeklyReport({ desk, report, now, station, project, filter, choose }: Props) {
  const [day, pick] = useState(() => previousWeek(now));
  const [retry, refresh] = useState(0);
  const [snapshot, set] = useState<{ key: string; inbox: Snapshot | null }>();
  const fb = desk.facebook;
  const key = fb.page_id && fb.synced ? [fb.page_id, fb.revision, retry].join(":") : "";
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    fetch("/api/hub?facebookInbox=" + fb.revision, { cache: "no-store", signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw Error();
        return res.json();
      })
      .then((inbox) => {
        if (!controller.signal.aborted) set({ key, inbox });
      })
      .catch(() => {
        if (!controller.signal.aborted) set({ key, inbox: null });
      });
    return () => controller.abort();
  }, [key, fb.revision]);
  const inbox = key && snapshot?.key === key ? snapshot.inbox : null;
  const choices = projects(desk.log);
  const stationKey =
    station && station !== "*" && !desk.directory.some((x) => x.station === station)
      ? "*"
      : station;
  const projectKey =
    project && project !== "*" && !choices.some((x) => x.topic === project) ? "*" : project;
  const w = useMemo(
    () => weekly(desk, report, inbox, { day, station: stationKey, project: projectKey }, now),
    [desk, report, inbox, day, stationKey, projectKey, now],
  );
  const c = w.coverage;
  const today = indiaDay(now),
    thisWeek = weekWindow(today).from;
  const loading = !!key && snapshot?.key !== key;
  const max = Math.max(1, ...w.topics.map((t) => t.engagement ?? 0));
  return (
    <div className="wk">
      <section className="panel wk-header">
        <div className="an-top">
          <div>
            <h2>
              <CalendarDays size={21} />
              Weekly report
            </h2>
            <strong aria-live="polite">
              {dayLabel(w.from)} – {dayLabel(w.to)} IST
            </strong>
          </div>
          <button className="primary" disabled={loading} onClick={() => download(w)}>
            <Download size={16} />
            Export weekly CSV
          </button>
        </div>
        <div className="wk-filters">
          <div>
            <label htmlFor="weekly-date">Week containing</label>
            <span className="wk-picker">
              <button
                aria-label="Previous week"
                disabled={w.from <= "2000-01-03"}
                onClick={() => pick(plusDays(w.from, -7))}
              >
                <ChevronLeft size={16} />
              </button>
              <input
                id="weekly-date"
                type="date"
                min="2000-01-03"
                max={today}
                value={day}
                onChange={(e) => {
                  if (e.target.value && e.target.validity.valid) pick(e.target.value);
                }}
              />
              <button
                aria-label="Next week"
                disabled={w.from >= thisWeek}
                onClick={() => pick(plusDays(w.from, 7))}
              >
                <ChevronRight size={16} />
              </button>
            </span>
          </div>
          <label>
            Station
            <select
              aria-label="Weekly station"
              value={stationKey}
              onChange={(e) => filter(e.target.value)}
            >
              <option value="*">All stations</option>
              {desk.directory.map((s) => (
                <option key={s.station} value={s.station}>
                  {s.name}
                </option>
              ))}
              <option value="">Unassigned</option>
            </select>
          </label>
          <label>
            Project
            <select
              aria-label="Weekly project"
              value={projectKey}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="*">All projects</option>
              {choices.map((p) => (
                <option key={p.topic} value={p.topic}>
                  {p.title} · {desk.directory.find((s) => s.station === p.station)?.code}
                </option>
              ))}
              <option value="">No project</option>
            </select>
          </label>
          <button
            onClick={() => {
              pick(previousWeek(now));
              filter("*");
              choose("*");
            }}
          >
            Reset filters
          </button>
        </div>
        <div className="wk-coverage">
          <small>
            Analytics · {num(c.loaded)} loaded posts{" "}
            {c.oldest && " · " + c.oldest + " to " + c.newest + " IST"} · Last sync{" "}
            {stamp(c.analytics)}
          </small>
          <small>
            Feed · {stamp(c.feed)} · {num(c.threads)} of {num(c.feedPosts)} threads saved · Latest
            comment sync {stamp(c.comments)}
          </small>
          {loading ? (
            <span role="status">Reading saved comments…</span>
          ) : (
            <>
              {w.warnings.length > 0 && <span className="wk-warning">{w.warnings.join(" ")}</span>}
              {key && !inbox && (
                <button className="text" onClick={() => refresh((v) => v + 1)}>
                  Retry saved inbox
                </button>
              )}
            </>
          )}
        </div>
        <small>
          Saved snapshots only · Up to 100 analytics posts, 25 feed posts and 50 recent top-level
          comments per post. A dash means unavailable. A zero is a recorded count.
        </small>
      </section>
      <div className="wk-columns">
        <section className="panel">
          <h3>
            <BarChart3 size={19} />
            Public response
          </h3>
          <small>
            Lifetime counts for Facebook posts published this week. Multi-station posts count once
            in the total.
          </small>
          <Metrics list={w.social} />
          <h4>Topics by lifetime interactions</h4>
          {w.topics.length ? (
            w.topics.map((t) => (
              <div className="wk-topic" key={t.topic}>
                <span>
                  {t.topic}{" "}
                  <small>
                    · {t.count} {t.count === 1 ? "post" : "posts"}
                  </small>
                </span>
                <strong>
                  {num(t.engagement)}
                  {t.partial && " *"}
                </strong>
                <div>
                  <i style={{ width: (100 * (t.engagement ?? 0)) / max + "%" }} />
                </div>
              </div>
            ))
          ) : (
            <p>
              {w.social[0].value === null
                ? "No saved analytics cover this week."
                : "No loaded posts match these filters."}
            </p>
          )}
          {w.partial && (
            <small>* Includes only known counts. Incomplete topics can appear lower.</small>
          )}
        </section>
        <section className="panel">
          <h3>
            <FileCheck2 size={19} />
            Railway evidence
          </h3>
          <small>
            Station records through {dayLabel(w.asAt)} IST. Reactions and views cannot establish
            railway action.
          </small>
          <Metrics list={w.metrics} />
          <details>
            <summary>How evidence is counted</summary>
            <p>
              Open follow-ups due during this week can also be overdue by the reporting day. Overdue
              includes older open reminders.
            </p>
            <p>
              Notices and railway responses need a second person's review. Checked official updates
              also need an exact station and source link match to an official Hub post.
            </p>
            <p>
              Corrections require both public links. Resolved issues require a proof link. Each
              record counts once per category. A project filter includes only that project and posts
              labelled with it.
            </p>
          </details>
        </section>
      </div>
      <section className="panel">
        <h3>
          <MessagesSquare size={19} />
          Replies to comments received this week
        </h3>
        {loading ? (
          <p>Reading saved inbox…</p>
        ) : (
          <>
            <small>
              Current status at {stamp(new Date(now).toISOString())}. Comments may belong to older
              posts. Own and ignored comments are excluded.
            </small>
            <Metrics list={w.reply} />
            <small>
              Pending includes unchecked threads. Median time uses the first confirmed direct Hub
              reply only. Page detections and manually recorded links have no reliable send time.
            </small>
          </>
        )}
      </section>
      <section className="panel">
        <h3>Station activity</h3>
        {w.records.length ? (
          <div className="wk-list">
            {w.records.map((r, i) => (
              <div key={i}>
                <span>
                  <b>{r.title}</b>
                  <small>
                    {r.station} · {r.kind}
                  </small>
                </span>
                <span className="wk-tag">{r.label}</span>
                <small>{dayLabel(r.day)}</small>
              </div>
            ))}
          </div>
        ) : (
          <p>No matching reminders or documented outcomes.</p>
        )}
        <small>
          Dates show the due date, independent review or first recorded link. Source documents may
          be older.
        </small>
      </section>
      <details className="panel">
        <summary>Posts in this report ({num(w.social[0].value)})</summary>
        <small>
          Counts are lifetime figures. Unique viewers may overlap across posts and are never added
          together.
        </small>
        <div className="wk-list">
          {w.posts.map((p, i) => (
            <div key={i}>
              <span>
                <b>{p.topic}</b>
                <small>
                  {p.station}
                  {p.project && " · " + p.project} · {dayLabel(p.day)}
                </small>
              </span>
              <span>
                {num(p.engagement)} interactions{p.partial ? " *" : ""}
                {p.official ? " · Checked official update" : ""}
              </span>
              <small>
                {num(p.views)} views · {num(p.unique)} unique viewers
              </small>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}
