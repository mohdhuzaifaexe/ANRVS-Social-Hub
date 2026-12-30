"use client";
import { useMemo, useState } from "react";
import {
  CalendarDays,
  ArrowUpRight,
  PenLine,
  CalendarCheck,
} from "lucide-react";
import type { Desk, Draft } from "../lib/desk";
import { indiaDay } from "../lib/calendar";
import { strategy, theme, followUp, type Strategy } from "../lib/strategy";
import { performance, type AnalyticsSnapshot } from "../lib/analytics";

const num = (n: number) => n.toLocaleString("en-IN");
const date = (day: string) =>
  new Date(day).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    weekday: "short",
    timeZone: "UTC",
  });
const posts = (n: number) => n + " " + (n === 1 ? "post" : "posts");
function Pattern({
  title,
  groups,
}: {
  title: string;
  groups: Strategy["topics"];
}) {
  const eligible = groups.filter((g) => g.count >= 3);
  const max = Math.max(1, ...eligible.map((g) => g.median));
  return (
    <section className="panel st-pattern">
      <h3>{title}</h3>
      {!eligible.length && <small>No group with three posts yet.</small>}
      {eligible.map((g) => (
        <div key={g.name}>
          <div className="an-top">
            <span>
              {g.name} <small>· {posts(g.count)}</small>
            </span>
            <b>{num(g.median)}</b>
          </div>
          <div className="an-track">
            <i style={{ width: (g.median / max) * 100 + "%" }} />
          </div>
        </div>
      ))}
      {eligible.length < groups.length && (
        <details>
          <summary>Small samples</summary>
          {groups
            .filter((g) => g.count < 3)
            .map((g) => (
              <small key={g.name}>
                {g.name} · {posts(g.count)}
              </small>
            ))}
        </details>
      )}
    </section>
  );
}
export function StrategyBoard({
  desk,
  report,
  now,
  compose,
  calendar,
  busy,
}: {
  desk: Desk;
  report: AnalyticsSnapshot;
  now: number;
  compose: (d: Draft) => void;
  calendar: (day: string) => void;
  busy: boolean;
}) {
  const today = indiaDay(now);
  const { items, directory, log } = desk;
  const page = desk.facebook.page_id!;
  const data = useMemo(
    () =>
      strategy(
        performance(
          report,
          page,
          items,
          directory,
          28,
          "*",
          "engagement",
          log,
          "*",
          true,
        ).rows,
        directory,
        items,
        report.asOf,
        today,
      ),
    [report, page, items, directory, log, today],
  );
  const [selection, select] = useState("");
  const [showAll, expand] = useState(false);
  const plan = data.weekPlan;
  const entry =
    plan.find((x) => x.day === selection) ??
    plan.find((x) => x.draft) ??
    plan[0];
  const { candidate, example, draft } = entry;
  const show = desk.me.role !== "Viewer";
  const proposed = plan.filter((x) => x.draft).length;
  const booked = plan.filter((x) => x.booked.length).length;
  return (
    <div className="st">
      {data.stale && (
        <div className="an-note">
          Last report from {data.last}. Refresh Analytics to include newer posts
          before choosing a draft.
        </div>
      )}
      <div className="an-top">
        <div>
          <h2>Seven-day Facebook plan</h2>
          <small>
            {date(plan[0].day)} – {date(data.through)} IST · Based on{" "}
            {posts(report.posts.length)} in the saved report
          </small>
        </div>
        <button onClick={() => calendar(entry.day)}>
          <CalendarDays size={16} />
          Open calendar
        </button>
      </div>
      <section className="panel st-week">
        <div className="st-list" role="group" aria-label="Suggested dates">
          {plan.map((item) => (
            <button
              key={item.day}
              aria-pressed={entry.day === item.day}
              onClick={() => select(item.day)}
            >
              <small>{date(item.day)}</small>
              <strong>
                {item.candidate?.station.name ??
                  (item.booked.length ? "Planned" : "Review day")}
              </strong>
              {item.booked.length > 0 && <CalendarCheck size={16} />}
            </button>
          ))}
        </div>
        <div className="st-choice">
          <div className="st-eyebrow">
            {date(entry.day)} ·{" "}
            {entry.booked.length
              ? "On calendar"
              : draft
                ? "Suggested post"
                : "Review day"}
          </div>
          {draft && candidate ? (
            <>
              <h2>
                {candidate.station.name} · {entry.idea}
              </h2>
              <small>
                {posts(candidate.count)} in the last 28 days ·{" "}
                {candidate.pending} other open · {candidate.planned} planned
                this week
              </small>
              {example && (
                <a href={example.link} target="_blank" rel="noreferrer">
                  Related post · {num(example.engagement!)} interactions{" "}
                  <ArrowUpRight size={15} />
                </a>
              )}
              <div className="st-caption" lang="hi">
                {draft.body}
              </div>
              {show && (
                <div>
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => compose({ ...draft })}
                  >
                    <PenLine size={16} />
                    Use as draft
                  </button>
                </div>
              )}
              <small>
                {show
                  ? "Edit and save the draft, then use Plan post to reserve the date."
                  : "A teammate with writing access can open this suggestion as a draft."}{" "}
                Nothing is scheduled or published automatically.
              </small>
            </>
          ) : entry.booked.length ? (
            <>
              <h2>Already planned</h2>
              {entry.booked.map((i) => (
                <div key={i.id} className="st-caption">
                  <strong>
                    {i.due?.slice(11)} IST · {i.state}
                  </strong>
                  <div>{i.title}</div>
                </div>
              ))}
              <small>
                This date stays reserved for the existing Facebook plan.
              </small>
            </>
          ) : (
            <p>
              No distinct prompt available. Review previous posts before adding
              another.
            </p>
          )}
        </div>
      </section>
      <small>
        {proposed} suggestions · {booked} planned days. The plan starts tomorrow
        and updates with your saved drafts, calendar and analytics.
      </small>
      <div className="an-trends">
        <section className="panel st-panel">
          <h2>Station coverage</h2>
          <small>
            Facebook posts since {data.start} IST in this report. Stations with
            fewer plans, open drafts and recent mentions come first.
          </small>
          {data.coverage.slice(0, showAll ? undefined : 6).map((s) => (
            <div key={s.station.station} className="st-row">
              <div className="an-top">
                <strong>{s.station.name}</strong>
                <b>{posts(s.count)}</b>
              </div>
              <small>
                {s.last ? "Last seen " + s.last : "No matching post loaded"} ·{" "}
                {s.planned} planned · {s.pending} other open
              </small>
            </div>
          ))}
          {data.coverage.length > 6 && (
            <button onClick={() => expand(!showAll)}>
              {showAll ? "Show fewer" : "Show all stations"}
            </button>
          )}
        </section>
        <section className="panel st-panel">
          <h2>Follow-up ideas</h2>
          <small>
            Top post per topic, ranked by lifetime interactions. Route matches
            are estimates. Check sources before making claims.
          </small>
          {data.examples.map((r) => (
            <div className="st-row" key={r.id}>
              <div className="an-top">
                <strong>{theme(r)}</strong>
                <b>{num(r.engagement!)}</b>
              </div>
              <div lang="hi">{followUp(theme(r))}</div>
              <a href={r.link} target="_blank" rel="noreferrer">
                View {r.day} post <ArrowUpRight size={14} />
              </a>
            </div>
          ))}
          {!data.examples.length && (
            <small>No qualifying post with a recognized topic yet.</small>
          )}
        </section>
      </div>
      <div>
        <h2>Topics and publishing times</h2>
        <small>
          Median lifetime interactions per post · {data.eligible} of{" "}
          {posts(report.posts.length)} with complete counts and at least 24
          hours of history at refresh. All times IST. Groups need three posts.
          Past results can reflect topic and post age.
        </small>
      </div>
      <div className="st-patterns">
        <Pattern title="Caption topic" groups={data.topics} />
        <Pattern title="Day of week" groups={data.weekdays} />
        <Pattern title="Time of day" groups={data.times} />
      </div>
    </div>
  );
}
