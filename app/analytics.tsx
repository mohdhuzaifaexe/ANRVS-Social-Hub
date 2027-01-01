"use client";

import { WeeklyReport } from "./weekly";
import { StrategyBoard } from "./strategy";
import { useEffect, useState } from "react";
import {
  BarChart3,
  Download,
  ExternalLink,
  RefreshCw,
  Users,
  Eye,
  ScanEye,
  ChartColumn,
} from "lucide-react";
import {
  exportCSV,
  growth,
  type PostLabel,
  interactions,
  labels,
  performance,
  type Stat,
  type AnalyticsSnapshot,
} from "../lib/analytics";
import type { Desk, Draft } from "../lib/desk";

const num = (n: number | null | undefined) =>
  n == null ? "—" : n.toLocaleString("en-IN");
const date = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "Asia/Kolkata",
  });
const stamp = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  }) + " IST";
type Data = ReturnType<typeof performance>;

function Chart({ data }: { data: Data }) {
  const [focus, select] = useState("");
  const peak = Math.max(1, ...data.byDay.map((d) => d.engagement ?? 0));
  const active =
    data.byDay.find((d) => d.day === focus) ??
    data.byDay.reduce((a, b) =>
      (a.engagement ?? (a.count ? -1 : -2)) >
      (b.engagement ?? (b.count ? -1 : -2))
        ? a
        : b,
    );
  return (
    <section className="panel an-chart">
      <h2>Interactions by publication date</h2>
      <small>
        Current counts grouped by the day each post went live in IST.
      </small>
      <div className="an-key">
        <span>
          Known interactions <b>{num(data.summary.engagement)}</b>
        </span>
        {interactions.map((stat) => (
          <span key={stat}>
            <i className={stat} />
            {labels[stat]} <b>{num(data.summary[stat])}</b>
          </span>
        ))}
      </div>
      <div className="an-bars">
        {data.byDay.map((d, i) => (
          <button
            type="button"
            key={d.day}
            aria-pressed={active === d}
            title={
              date(d.day) +
              " · " +
              d.count +
              " posts · " +
              num(d.engagement) +
              " known interactions"
            }
            aria-label={
              date(d.day) +
              ", " +
              d.count +
              " posts, " +
              num(d.engagement) +
              " known interactions"
            }
            onClick={() => select(d.day)}
            onFocus={() => select(d.day)}
            onMouseEnter={() => select(d.day)}
          >
            <span className="an-stack">
              {interactions.map((stat) => (
                <i
                  key={stat}
                  className={stat}
                  style={{ height: ((d[stat] ?? 0) * 100) / peak + "%" }}
                />
              ))}
              {d.count > 0 && !d.engagement && (
                <em>{d.engagement === null ? "–" : "0"}</em>
              )}
            </span>
            <span>
              {data.byDay.length === 7 || i % 5 === 0
                ? Number(d.day.slice(-2))
                : ""}
            </span>
          </button>
        ))}
      </div>
      <div className="an-detail">
        <b>
          {date(active.day)} · {active.count}{" "}
          {active.count === 1 ? "post" : "posts"}
        </b>
        {active.count > 0 &&
          interactions.map((k) => (
            <span key={k}>
              {labels[k]} {num(active[k])}
            </span>
          ))}
      </div>
    </section>
  );
}

function signed(n: number) {
  return (n > 0 ? "+" : "") + num(n);
}
function Trends({
  data,
  report,
  days,
}: {
  data: Data;
  report: AnalyticsSnapshot;
  days: 7 | 28;
}) {
  const { points, change } = growth(report, days);
  const low = Math.min(...points.map((p) => p.followers));
  const high = Math.max(...points.map((p) => p.followers));
  const now = data.summary,
    before = data.previous;
  const valid =
    !data.limitedComparison &&
    !now.partial &&
    !before.partial &&
    now.engagement !== null &&
    before.engagement !== null;
  return (
    <div className="an-trends">
      <section className="panel an-history">
        <div className="an-top">
          <h2>Follower history</h2>
          <b>{change === null ? "—" : signed(change) + " net"}</b>
        </div>
        {points.length < 2 ? (
          <small>
            {points.length === 0
              ? "No follower counts available in this period."
              : "Refresh on another day to see growth. One reading is saved per day in IST."}
          </small>
        ) : (
          <>
            <div className="an-spark" aria-hidden="true">
              {points.map((p) => (
                <i
                  key={p.day}
                  title={p.day + " · " + num(p.followers)}
                  style={{
                    height:
                      (high === low
                        ? 50
                        : 12 + (88 * (p.followers - low)) / (high - low)) + "%",
                  }}
                />
              ))}
            </div>
            <div className="an-top">
              <small>
                {date(points[0].day)} · {num(points[0].followers)}
              </small>
              <small>
                {date(points[points.length - 1].day)} ·{" "}
                {num(points[points.length - 1].followers)}
              </small>
            </div>
            <details>
              <summary>{points.length} days with readings</summary>
              {points
                .slice()
                .reverse()
                .map((p) => (
                  <div className="an-top" key={p.day}>
                    <small>{p.day}</small>
                    <b>{num(p.followers)}</b>
                  </div>
                ))}
            </details>
          </>
        )}
      </section>
      {!data.archive && (
        <section className="panel an-history">
          <div className="an-top">
            <h2>Post comparison</h2>
            {valid && (
              <b>{signed(now.engagement! - before.engagement!)} interactions</b>
            )}
          </div>
          {(
            [
              [data.from, data.to, now],
              [data.previousFrom, data.previousTo, before],
            ] as const
          ).map(([start, end, stats]) => {
            return (
              <div className="an-top" key={String(start)}>
                <span>
                  {date(String(start))} – {date(String(end))} · {stats.count}{" "}
                  {stats.count === 1 ? "post" : "posts"}
                </span>
                <b>
                  {num(stats.engagement)}
                  {stats.partial ? "*" : ""}
                </b>
              </div>
            );
          })}
          <small>
            {data.limitedComparison
              ? "Older posts may be missing. Comparison limited to loaded posts. "
              : null}
            Lifetime interactions by publication date. Older posts have had more
            time to collect responses.{" "}
            {now.partial || before.partial ? "* Partial counts." : ""}
          </small>
        </section>
      )}
    </div>
  );
}

function Breakdown({
  data,
  project,
  choose,
}: {
  data: Data;
  project: string;
  choose: (key: string) => void;
}) {
  return (
    <div className="an-trends">
      <section className="panel an-history">
        <h2>Railway projects</h2>
        <small>
          Known interactions for the selected station. Select a project to
          filter.
        </small>
        {!data.railways.length && <small>No matching posts.</small>}
        {data.railways.map((g) => (
          <button
            className="an-top"
            key={g.key}
            aria-pressed={project === g.key}
            onClick={() => choose(project === g.key ? "*" : g.key)}
          >
            <span>
              {g.name}{" "}
              <small>
                · {g.count} {g.count === 1 ? "post" : "posts"}
              </small>
            </span>
            <b>{num(g.engagement)}</b>
          </button>
        ))}
        {!data.directory.length && (
          <small>
            Create a Project in Stations, then choose Edit labels on a post to
            link it.
          </small>
        )}
      </section>
      <section className="panel an-history">
        <h2>Content performance</h2>
        <small>
          Average interactions per post by estimated caption topic. A dash means
          incomplete counts.
        </small>
        {data.content.map((g) => (
          <div className="an-top an-topic" key={g.key}>
            <span>
              {g.name}{" "}
              <small>
                · {g.count} {g.count === 1 ? "post" : "posts"}
              </small>
            </span>
            <b>{num(g.average)}</b>
          </div>
        ))}
        {!data.content.length && <small>No matching posts.</small>}
      </section>
    </div>
  );
}

function Labels({
  row,
  desk,
  directory,
  save,
  busy,
}: {
  row: Data["rows"][number];
  desk: Desk;
  directory: Data["directory"];
  save: (label: PostLabel | null) => Promise<unknown>;
  busy: boolean;
}) {
  const [open, toggle] = useState(false);
  const [keys, assign] = useState(row.keys);
  const [project, link] = useState(row.project);
  if (!open)
    return (
      <button
        className="text an-edit"
        onClick={() => {
          assign(row.keys);
          link(row.project);
          toggle(true);
        }}
      >
        Edit labels
      </button>
    );
  return (
    <section className="an-labels">
      <strong>Stations for this post</strong>
      <div>
        {desk.directory.map((s) => (
          <label key={s.station}>
            <input
              type="checkbox"
              disabled={busy}
              checked={keys.includes(s.station)}
              onChange={(e) =>
                assign(
                  e.target.checked
                    ? [...keys, s.station]
                    : keys.filter((k) => k !== s.station),
                )
              }
            />
            {s.name}
          </label>
        ))}
      </div>
      <label>
        Railway project
        <select
          aria-label="Railway project"
          value={project}
          disabled={busy}
          onChange={(e) => link(e.target.value)}
        >
          <option value="">No project</option>
          {directory.map((t) => (
            <option key={t.topic} value={t.topic}>
              {t.title} ·{" "}
              {desk.directory.find((s) => s.station === t.station)?.name}
            </option>
          ))}
        </select>
      </label>
      <small>
        The CSV includes the project title. Leave all stations unchecked to mark
        Unassigned. Reset clears the project and restores automatic matching.
      </small>
      <div className="an-tools">
        <button
          disabled={busy || keys.length > 50}
          className="primary"
          onClick={() => save({ stations: keys, project: project || null })}
        >
          Save labels
        </button>
        <button disabled={busy} onClick={() => toggle(false)}>
          Cancel
        </button>
        {(row.basis === "Manual" || row.basis === "Check station") && (
          <button disabled={busy} onClick={() => save(null)}>
            Reset labels
          </button>
        )}
      </div>
    </section>
  );
}

export function Analytics({
  now,
  compose,
  calendar,
  desk,
  busy,
  accounts,
  refresh,
  classify,
}: {
  desk: Desk;
  busy: boolean;
  accounts: () => void;
  refresh: () => Promise<unknown>;
  now: number;
  compose: (draft: Draft) => void;
  calendar: (day: string) => void;
  classify: (post: string, label: PostLabel | null) => Promise<unknown>;
}) {
  const fb = desk.facebook;
  const [saved, set] = useState<{
    pageId: string;
    revision: number;
    report: AnalyticsSnapshot | null;
  } | null>(null);
  const [failed, fail] = useState(false);
  const [retry, load] = useState(0);
  const [days, period] = useState<7 | 28>(28);
  const [station, filter] = useState("*");
  const [project, choose] = useState("*");
  const [weekly, showWeekly] = useState(false);
  const [strategy, showStrategy] = useState(false);
  const [archive, showAll] = useState(false);
  function reset() {
    filter("*");
    choose("*");
  }
  const [sort, order] = useState<Stat>("engagement");
  const [running, sync] = useState(false);
  const pageId = fb.page_id;
  useEffect(() => {
    if (!pageId) return;
    const controller = new AbortController();
    fail(false);
    fetch("/api/hub?facebookAnalytics=" + fb.revision, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (response) => {
        if (!response.ok) throw Error();
        const { report } = await response.json();
        if (!controller.signal.aborted) set({ pageId, revision: fb.revision, report });
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          set(null);
          fail(true);
        }
      });
    return () => controller.abort();
  }, [pageId, fb.revision, retry]);
  const current = saved?.pageId === pageId && saved?.revision === fb.revision;
  const report = current ? saved.report : null;
  const tabs = (
    <div className="an-period st-toggle" role="group" aria-label="Analytics view">
      <button aria-pressed={!weekly && !strategy} onClick={() => {
        showWeekly(false);
        showStrategy(false);
      }}>Performance</button>
      {report && <button aria-pressed={!weekly && strategy} onClick={() => {
        showWeekly(false);
        showStrategy(true);
      }}>Content strategy</button>}
      <button aria-pressed={weekly} onClick={() => showWeekly(true)}>Weekly report</button>
    </div>
  );
  if (weekly) return (
    <div className="an">
      {tabs}
      {pageId && failed && <div className="an-note" role="alert">
        Saved analytics could not be read.
        <button onClick={() => load(v => v + 1)}>Try again</button>
      </div>}
      {pageId && !failed && !current
        ? <p role="status">Loading saved analytics…</p>
        : <WeeklyReport desk={desk} now={now} report={report}
            station={station} project={project} filter={filter} choose={choose} />}
    </div>
  );
  if (!pageId)
    return (
      <div className="an">
      {tabs}
      <section className="panel an-empty">
        <ChartColumn size={32} />
        <h2>Facebook analytics</h2>
        <p>Connect the Samiti Page to start a report.</p>
        <button onClick={accounts}>Open social accounts</button>
      </section>
      </div>
    );
  const canSync =
    !desk.preview && desk.me.role === "Admin" &&
    (desk.hosted ? fb.ready : window.location.hostname === "127.0.0.1" &&
    window.location.protocol === "http:");
  const key = days === 7 ? "week" : "days_28";
  const stats = report?.[key];
  const data = report
    ? performance(
        report,
        pageId,
        desk.items,
        desk.directory,
        days,
        station,
        sort,
        desk.log,
        project,
        archive,
      )
    : null;
  const max = Math.max(
    1,
    ...(data?.groups.map((g) => g.engagement ?? 0) ?? []),
  );
  function download() {
    if (!report || !pageId || !data?.rows.length) return;
    const blob = new Blob([exportCSV(report, pageId, data, key)], {
      type: "text/csv;charset=utf-8",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download =
      "ANRVS-Facebook-" +
      data.to +
      (archive ? "-all" : "-" + days + "d") +
      ".csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  return (
    <div className="an">
      <div className="an-top">
        <div>
          <strong>{fb.name}</strong>
          <small>
            {report
              ? "Last analytics refresh · " + stamp(report.asOf)
              : "Facebook Page · " + pageId}
          </small>
        </div>
        <div className="an-tools">
          {!strategy && (
            <div
              className="an-period"
              aria-label="Reporting period"
              role="group"
            >
              {([7, 28] as const).map((d) => (
                <button
                  key={d}
                  aria-pressed={days === d}
                  onClick={() => {
                    period(d);
                    reset();
                    showAll(false);
                  }}
                >
                  {d} days
                </button>
              ))}
            </div>
          )}
          {canSync && (
            <button
              className="primary"
              disabled={
                busy || running || !fb.ready || fb.status === "Reconnect"
              }
              onClick={async () => {
                sync(true);
                try {
                  await refresh();
                  reset();
                } finally {
                  sync(false);
                }
              }}
            >
              <RefreshCw size={16} />
              {running ? "Refreshing…" : "Refresh analytics"}
            </button>
          )}
        </div>
      </div>
      {tabs}
      {!desk.preview && (!fb.ready ||
        fb.status !== "Verified" ||
        fb.insights_grant !== true) && (
        <div className="an-note">
          {!fb.ready || fb.status !== "Verified"
            ? "Check the Page connection. Saved figures may be out of date."
            : "Post engagement works without Insights. For views and unique viewers, reconnect the same Page with read_insights."}
          <button className="text" onClick={accounts}>
            Open social accounts
          </button>
        </div>
      )}
      {failed ? (
        <div className="an-note" role="alert">
          Could not load analytics. Refresh the workspace or{" "}
          <button onClick={() => load((v) => v + 1)}>Try again</button>
        </div>
      ) : !current ? (
        <p role="status">Loading saved analytics…</p>
      ) : !report || !data || !stats ? (
        <section className="panel an-empty">
          <BarChart3 size={34} />
          <h2>No report yet</h2>
          <p>
            {canSync
              ? "Choose Refresh analytics to read recent public posts and available metrics."
              : "An admin can refresh analytics for the team."}
          </p>
          <small>
            This check does not publish anything or change your inbox.
          </small>
        </section>
      ) : strategy ? (
        <StrategyBoard
          report={report}
          desk={desk}
          now={now}
          compose={compose}
          calendar={calendar}
          busy={busy}
        />
      ) : (
        <>
          <div className="an-kpis">
            {(
              [
                ["Page followers", Users, report.followers, "At last refresh"],
                [
                  "Content views",
                  Eye,
                  stats.views?.value,
                  stats.views
                    ? days + " days ending " + stamp(stats.views.end)
                    : "Not returned by Meta",
                ],
                [
                  "Unique viewers",
                  ScanEye,
                  stats.unique?.value,
                  stats.unique
                    ? days + " days ending " + stamp(stats.unique.end)
                    : "Not returned by Meta",
                ],
              ] as const
            ).map(([title, Icon, n, hint]) => (
              <section key={title} className="panel">
                <span>
                  <Icon size={18} />
                  {title}
                </span>
                <strong>{num(n)}</strong>
                <small>{hint}</small>
              </section>
            ))}
          </div>
          <Trends data={data} report={report} days={days} />
          <div className="an-top">
            <div>
              <h2>Post performance</h2>
              <small>
                {archive
                  ? data.from + " – " + data.to
                  : date(data.from) + " – " + date(data.to)}{" "}
                IST · {data.rows.length} of {report.posts.length} loaded posts
              </small>
            </div>
            <div className="an-tools">
              <button
                aria-pressed={archive}
                onClick={() => {
                  reset();
                  showAll(!archive);
                }}
              >
                {archive ? "Back to " + days + " days" : "All loaded"}
              </button>
              <select
                aria-label="Analytics station"
                value={station}
                onChange={(e) => filter(e.target.value)}
              >
                <option value="*">All stations</option>
                {station !== "*" &&
                  !data.groups.some((g) => g.key === station) && (
                    <option value={station}>
                      {desk.directory.find((s) => s.station === station)
                        ?.name ?? "Unassigned"}
                    </option>
                  )}
                {data.groups.map((g) => (
                  <option key={g.key} value={g.key}>
                    {g.name}
                  </option>
                ))}
              </select>
              <button onClick={download} disabled={!data.rows.length}>
                <Download size={16} />
                Export CSV
              </button>
            </div>
          </div>
          {project !== "*" && (
            <div className="an-top an-note">
              Project ·{" "}
              {data.directory.find((t) => t.topic === project)?.title ??
                "No project"}
              <button onClick={() => choose("*")}>Clear project</button>
            </div>
          )}
          <small>
            Page totals above use Meta’s reporting periods. Below, counts are
            lifetime figures for posts published during the selected dates. A
            dash means unavailable. CSV leaves these values blank.
          </small>
          {data.summary.partial && (
            <small className="an-note">
              Some interaction counts are missing. Totals and rankings include
              only reported counts.
            </small>
          )}
          {data.incomplete && (
            <small className="an-note">
              Older posts may be missing. Refresh checks up to 100 recent posts.
            </small>
          )}
          {data.overlap && (
            <small className="an-note">
              A post can appear under several stations. The overall totals and
              CSV count it once.
            </small>
          )}
          {data.rows.length === 0 ? (
            <section className="panel an-empty">
              <h2>No posts in this selection</h2>
              <p>Try All loaded or another filter.</p>
              <button onClick={reset}>Clear filters</button>
            </section>
          ) : (
            <>
              <div className={archive ? "an-archive" : "an-grid"}>
                {!archive && (
                  <Chart
                    data={data}
                    key={project + station + days + report.asOf}
                  />
                )}
                <section className="panel an-stations">
                  <h2>Stations</h2>
                  <small>
                    Known interactions · Select a station to filter posts
                  </small>
                  {data.groups.map((g) => (
                    <button
                      key={g.key}
                      aria-pressed={station === g.key}
                      onClick={() => filter(station === g.key ? "*" : g.key)}
                    >
                      <span>
                        {g.name}{" "}
                        <small>
                          · {g.count} {g.count === 1 ? "post" : "posts"}
                        </small>
                      </span>
                      <b>{num(g.engagement)}</b>
                      <span className="an-track">
                        <i
                          style={{
                            width: ((g.engagement ?? 0) * 100) / max + "%",
                          }}
                        />
                      </span>
                    </button>
                  ))}
                  <small>
                    Manual labels take priority, followed by Hub links.
                    Estimated matches prefer a chord-line route in the heading.
                  </small>
                </section>
              </div>
              <Breakdown data={data} project={project} choose={choose} />
              <section className="panel an-ranking">
                <div className="an-top">
                  <h2>Top posts</h2>
                  <select
                    aria-label="Rank posts by"
                    value={sort}
                    onChange={(e) => order(e.target.value as Stat)}
                  >
                    {Object.entries(labels).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                {data.rows.every((r) => r[sort] === null) && (
                  <p>{labels[sort]} unavailable. Showing newest posts first.</p>
                )}
                {data.rows.map((r, i) => (
                  <article key={r.id + ":" + fb.revision}>
                    <div>
                      <small>
                        {r[sort] !== null ? "#" + (i + 1) + " · " : ""}
                        {archive ? r.day : date(r.published)} · {r.station} ·{" "}
                        {r.basis}
                        {r.projectName ? " · " + r.projectName : ""}
                      </small>
                      <a href={r.link} target="_blank" rel="noreferrer">
                        <span dir="auto">
                          {r.text || "Post without a caption"}
                        </span>
                        <ExternalLink size={15} />
                      </a>
                    </div>
                    <dl>
                      {(Object.keys(labels) as Stat[]).map((k) => (
                        <div className={sort === k ? "an-accent" : ""} key={k}>
                          <dt>{labels[k]}</dt>
                          <dd>
                            {num(r[k])}
                            {k === "engagement" &&
                            r.partial &&
                            r.engagement !== null
                              ? "*"
                              : ""}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    {canSync && (
                      <Labels
                        row={r}
                        desk={desk}
                        busy={busy}
                        directory={data.directory}
                        save={async (label) => {
                          await classify(r.id, label);
                        }}
                      />
                    )}
                  </article>
                ))}
                {data.summary.partial && <small>* Partial total</small>}
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
