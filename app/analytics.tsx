"use client";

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
  interactions,
  labels,
  performance,
  type Stat,
  type AnalyticsSnapshot,
} from "../lib/analytics";
import type { Desk } from "../lib/desk";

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

export function Analytics({
  desk,
  busy,
  accounts,
  refresh,
}: {
  desk: Desk;
  busy: boolean;
  accounts: () => void;
  refresh: () => Promise<unknown>;
}) {
  const fb = desk.facebook;
  const [saved, set] = useState<{
    revision: number;
    report: AnalyticsSnapshot | null;
  } | null>(null);
  const [failed, fail] = useState(false);
  const [retry, load] = useState(0);
  const [days, period] = useState<7 | 28>(28);
  const [station, filter] = useState("*");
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
        if (!controller.signal.aborted) set({ revision: fb.revision, report });
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true);
      });
    return () => controller.abort();
  }, [pageId, fb.revision, retry]);
  if (!pageId)
    return (
      <section className="panel an-empty">
        <ChartColumn size={32} />
        <h2>Facebook analytics</h2>
        <p>Connect the Samiti Page to start a report.</p>
        <button onClick={accounts}>Open social accounts</button>
      </section>
    );
  const canSync =
    desk.me.role === "Admin" &&
    window.location.hostname === "127.0.0.1" &&
    window.location.protocol === "http:";
  const report = saved?.revision === fb.revision ? saved.report : null;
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
    a.download = "ANRVS-Facebook-" + data.to + "-" + days + "d.csv";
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
          <div className="an-period" aria-label="Reporting period" role="group">
            {([7, 28] as const).map((d) => (
              <button
                key={d}
                aria-pressed={days === d}
                onClick={() => {
                  period(d);
                  filter("*");
                }}
              >
                {d} days
              </button>
            ))}
          </div>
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
                  filter("*");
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
      {(!fb.ready ||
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
      ) : saved?.revision !== fb.revision ? (
        <p role="status">Loading saved analytics…</p>
      ) : !report || !data || !stats ? (
        <section className="panel an-empty">
          <BarChart3 size={34} />
          <h2>No report yet</h2>
          <p>
            {canSync
              ? "Choose Refresh analytics to read recent public posts and available metrics."
              : "A local admin can refresh analytics for the team."}
          </p>
          <small>
            This check does not publish anything or change your inbox.
          </small>
        </section>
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
          <div className="an-top">
            <div>
              <h2>Post performance</h2>
              <small>
                {date(data.from)} – {date(data.to)} IST · {data.rows.length} of{" "}
                {report.posts.length} recent posts · Up to 25 checked
              </small>
            </div>
            <div className="an-tools">
              <select
                aria-label="Analytics station"
                value={station}
                onChange={(e) => filter(e.target.value)}
              >
                <option value="*">All stations</option>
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
          {report.posts.length === 25 &&
            data.groups.reduce((n, group) => n + group.count, 0) === 25 && (
              <small className="an-note">
                This window may contain older posts beyond the latest 25.
              </small>
            )}
          {data.rows.length === 0 ? (
            <section className="panel an-empty">
              <h2>No posts in this selection</h2>
              <p>Try 28 days or another station.</p>
            </section>
          ) : (
            <>
              <div className="an-grid">
                <Chart data={data} key={station + days + report.asOf} />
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
                    Hub links take priority. A single station name in a caption
                    is an estimate. Ambiguous posts stay unassigned.
                  </small>
                </section>
              </div>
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
                  <article key={r.id}>
                    <div>
                      <small>
                        {r[sort] !== null ? "#" + (i + 1) + " · " : ""}
                        {date(r.published)} · {r.station} · {r.basis}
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
