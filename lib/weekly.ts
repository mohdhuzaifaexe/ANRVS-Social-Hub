import type { Desk, Entry } from "./desk";
import {
  attribution,
  cell,
  linkedPosts,
  performance,
  projects,
  summarize,
  type AnalyticsSnapshot,
} from "./analytics";
import { datesFor, indiaDay, plusDays } from "./calendar";
import { independentlyReviewed, isClosed, latestRecords } from "./evidence";
import { analyzeComment } from "./assistant";
import { inboxRows, responseStats, type Snapshot } from "./inbox";

const dayMs = 86400000;
export function previousWeek(now: number) {
  return plusDays(datesFor(indiaDay(now), true)[0], -7);
}
export function weekWindow(day: string) {
  const days = datesFor(day, true);
  const from = days[0],
    to = days[6];
  const start = Date.parse(from + "T00:00:00+05:30");
  return { from, to, start, end: start + 7 * dayMs };
}
export type Filters = { day: string; station: string; project: string };
type Metric = { label: string; value: number | null; unit: string };
const metric = (label: string, value: number | null, unit = "records"): Metric => ({
  label,
  value,
  unit,
});
const valid = (date: string) => Number.isFinite(Date.parse(date));
const matches = (key: string, keys: string[]) =>
  key === "*" || (key === "" ? !keys.length : keys.includes(key));
const byProject = (project: string, topic: string) => project === "*" || project === topic;
const stationName = (desk: Desk, key: string) =>
  desk.directory.find((s) => s.station === key)?.name ?? "Unassigned";
const reviewed = (e: Entry, cutoff: number) =>
  independentlyReviewed(e) &&
  Date.parse(e.proof!.reviewed_at!) >= Date.parse(e.updated) &&
  Date.parse(e.proof!.reviewed_at!) < cutoff;

// Compare the first appearance of each piece of proof across all revisions.
// A note edit, an unchanged URL or another review cannot create a second outcome.
function outcomes(desk: Desk, f: Filters, start: number, cutoff: number) {
  const history = desk.log.filter(
    (e) =>
      Date.parse(e.updated) < cutoff &&
      matches(f.station, [e.station]) &&
      byProject(f.project, e.kind === "Project" ? e.topic : ""),
  );
  const latest = latestRecords(history).filter((e) => e.tracker?.operation !== "Archive");
  const active = new Set(latest.map((x) => x.topic));
  const asAt = indiaDay(cutoff - 1);
  const from = indiaDay(start);
  const open = latest.filter((e) => !isClosed(e.status) && e.follow_up);
  const due = open.filter((e) => e.follow_up! >= from && e.follow_up! <= asAt);
  const overdue = open.filter((e) => e.follow_up! < asAt);
  const records: { label: string; day: string; title: string; station: string; kind: string }[] =
    [];
  function detail(e: Entry, label: string, day: string) {
    records.push({
      label,
      day,
      title: e.title,
      station: stationName(desk, e.station),
      kind: e.kind,
    });
  }
  for (const e of open) {
    if (e.follow_up! <= asAt) detail(e, e.follow_up! < asAt ? "Overdue" : "Due", e.follow_up!);
  }
  const first = new Map<string, { time: number; e: Entry; label: string }>();
  function add(label: string, e: Entry, identity: string, time: string) {
    const key = JSON.stringify([label, e.topic, identity]);
    const at = Date.parse(time);
    if (at < (first.get(key)?.time ?? Infinity)) first.set(key, { time: at, e, label });
  }
  for (const e of history) {
    const p = e.proof;
    if (
      !p ||
      !active.has(e.topic) ||
      e.tracker?.operation === "Restore" ||
      e.tracker?.operation === "Archive"
    )
      continue;
    if (p.original_post && p.correction_url && p.original_post !== p.correction_url)
      add("Correction", e, p.correction_url, e.updated);
    if (e.kind === "Issue" && e.status === "Resolved" && p.resolution_proof)
      add("Resolution with proof", e, p.resolution_proof, e.updated);
    if (reviewed(e, cutoff)) {
      const source = JSON.stringify([e.evidence, e.document_date, e.reference || e.source]);
      if (e.evidence === "Official notice" && !["Petition", "Field report"].includes(p.claim_type))
        add("Reviewed notice", e, source, p.reviewed_at!);
      if (p.claim_type === "Railway response") add("Railway response", e, source, p.reviewed_at!);
    }
  }
  const counted = new Set<string>();
  for (const { time, e, label } of [...first.values()].sort((a, b) => b.time - a.time)) {
    if (time < start || time >= cutoff) continue;
    const key = label + "|" + e.topic;
    if (counted.has(key)) continue;
    counted.add(key);
    detail(e, label, indiaDay(time));
  }
  const total = (label: string) =>
    desk.proofReady ? records.filter((r) => r.label === label).length : null;
  const checked = latest.filter(
    (e) =>
      reviewed(e, cutoff) &&
      e.source &&
      !["Petition", "Field report"].includes(e.proof!.claim_type),
  );
  return {
    records: records.sort((a, b) => b.day.localeCompare(a.day)),
    checked,
    asAt,
    due: due.length,
    overdue: overdue.length,
    notices: total("Reviewed notice"),
    corrections: total("Correction"),
    responses: total("Railway response"),
    resolved: total("Resolution with proof"),
  };
}

export function weekly(
  desk: Desk,
  report: AnalyticsSnapshot | null,
  inbox: Snapshot | null,
  f: Filters,
  now: number,
) {
  const { from, to, start, end } = weekWindow(f.day);
  const cutoff = Math.min(end, now + 1);
  const inWeek = (value: string) => Date.parse(value) >= start && Date.parse(value) < cutoff;
  const page = desk.facebook.page_id;
  const directory = projects(desk.log);
  const evidence = outcomes(desk, f, start, cutoff);
  const validReport = report && page && valid(report.asOf) ? report : null;
  const ids = new Set<string>();
  const loaded = (validReport?.posts ?? []).filter((p) => {
    if (
      !p.id ||
      ids.has(p.id) ||
      !valid(p.published) ||
      Date.parse(p.published) > Date.parse(validReport!.asOf)
    )
      return false;
    ids.add(p.id);
    return true;
  });
  const archive = validReport
    ? performance(
        { ...validReport, posts: loaded },
        page!,
        desk.items,
        desk.directory,
        7,
        f.station,
        "engagement",
        desk.log,
        f.project,
        true,
      )
    : null;
  const postCoverage = !!(
    archive &&
    Date.parse(validReport!.asOf) >= start &&
    !(archive.incomplete && (!loaded.length || archive.oldest > to))
  );
  const rows = (archive?.rows ?? []).filter((p) => inWeek(p.published));
  const stats = summarize(rows);
  const topics = [...new Set(rows.map((p) => p.topic))]
    .map((topic) => ({
      topic,
      ...summarize(rows.filter((p) => p.topic === topic)),
    }))
    .sort((a, b) => (b.engagement ?? -1) - (a.engagement ?? -1) || a.topic.localeCompare(b.topic));
  const posts = rows.map((p) => {
    const links = linkedPosts(p, page!, desk.items);
    const item = links.length === 1 ? links[0] : null;
    const official = !!(
      item &&
      item.category === "Official update" &&
      item.source &&
      p.keys.includes(item.station) &&
      evidence.checked.some((e) => e.station === item.station && e.source === item.source)
    );
    return {
      day: p.day,
      topic: p.topic,
      station: p.station,
      project: p.projectName,
      views: p.views,
      unique: p.unique,
      reactions: p.reactions,
      comments: p.comments,
      shares: p.shares,
      engagement: p.engagement,
      partial: p.partial,
      official: desk.proofReady ? official : null,
    };
  });
  const social = [
    metric("Posts published", postCoverage ? posts.length : null, "posts"),
    metric("Lifetime interactions", stats.engagement, "interactions"),
    metric("Reactions", stats.reactions, "reactions"),
    metric("Comments", stats.comments, "comments"),
    metric("Shares", stats.shares, "shares"),
  ];
  // Only use dates of the comments themselves. The parent post can be older.
  const feed = inbox && page ? inbox : null;
  const threads = (feed?.posts ?? []).map((p) => feed!.threads[p.id]).filter(Boolean);
  const projectIds = new Set(directory.map((r) => r.topic));
  const comments = feed
    ? inboxRows(desk, feed, attribution, analyzeComment).filter((r) => {
        const project = feed.tags?.[r.post.id]?.project ?? "";
        return (
          !r.ignored &&
          inWeek(r.comment.created) &&
          matches(f.station, r.keys) &&
          byProject(f.project, projectIds.has(project) ? project : "")
        );
      })
    : [];
  // A recent sync can contain only newer comments when a thread hits the cap.
  // Do not turn a wholly unavailable historical week into a zero-reply week.
  const capped = (t: (typeof threads)[number]) => t.atLimit || t.comments.length >= 50;
  const known = threads.some((t) =>
    Date.parse(t.synced) >= start &&
    (!capped(t) || t.comments.some((c) => Date.parse(c.created) < cutoff)),
  );
  const replies = responseStats(
    comments.map((r) => ({
      ...r,
      elapsed: r.team && r.item && Date.parse(r.item.updated) <= now ? r.elapsed : null,
    })),
  );
  const reply = [
    metric("Comments in inbox", known ? comments.length : null, "comments"),
    metric("Pending", known ? replies.pending : null, "comments"),
    metric(
      "Pending over 24h",
      known
        ? comments.filter((r) => r.pending && now - Date.parse(r.comment.created) > dayMs).length
        : null,
      "comments",
    ),
    metric("Page only", known ? replies.pageOnly : null, "comments"),
    metric("Team replied", known ? replies.team : null, "comments"),
    metric("Median first reply", replies.median, "ms"),
    metric("Timed replies", known ? replies.measured : null, "comments"),
  ];
  const metrics = [
    metric("Due this week", evidence.due),
    metric("Overdue", evidence.overdue),
    metric(
      "Checked official updates",
      postCoverage && desk.proofReady ? posts.filter((p) => p.official).length : null,
      "posts",
    ),
    metric("Reviewed notices", evidence.notices),
    metric("Corrections", evidence.corrections),
    metric("Railway responses", evidence.responses),
    metric("Resolved with proof", evidence.resolved),
  ];
  const warnings: string[] = [];
  if (end > now) warnings.push("Week still in progress.");
  if (!archive) warnings.push("Facebook analytics unavailable.");
  else {
    if (archive.incomplete && (!loaded.length || archive.oldest >= from))
      warnings.push("Older posts may be missing.");
    if (Date.parse(validReport!.asOf) < cutoff - 1)
      warnings.push("Analytics were saved before the end of this period.");
    if (stats.partial) warnings.push("Some post counts are missing. Totals use available values.");
    if (loaded.length !== validReport!.posts.length)
      warnings.push("Duplicate or invalid posts were omitted.");
  }
  if (
    page &&
    (desk.facebook.sync_notice || ["Check failed", "Reconnect"].includes(desk.facebook.status))
  )
    warnings.push("Check the Facebook connection and latest sync notice.");
  if (!threads.length) warnings.push("No saved comment threads.");
  else if (!known) warnings.push("No comment sync covers this week.");
  else if (
    threads.length < feed!.posts.length ||
    threads.some((t) => capped(t) || Date.parse(t.synced) < cutoff - 1)
  )
    warnings.push("Comment coverage is partial or out of date.");
  if (!desk.proofReady) warnings.push("Independent evidence details are unavailable.");
  const dates = loaded.map((p) => indiaDay(Date.parse(p.published))).sort();
  const synced = threads
    .map((t) => t.synced)
    .filter(valid)
    .sort((a, b) => Date.parse(b) - Date.parse(a))[0];
  return {
    from,
    to,
    asAt: evidence.asAt,
    station: f.station === "*" ? "All stations" : stationName(desk, f.station),
    project:
      f.project === "*"
        ? "All projects"
        : (directory.find((x) => x.topic === f.project)?.title ?? "No project"),
    posts,
    topics,
    social,
    reply,
    metrics,
    records: evidence.records,
    warnings,
    partial: stats.partial,
    coverage: {
      loaded: archive ? loaded.length : null,
      oldest: dates[0],
      newest: dates.at(-1),
      analytics: validReport?.asOf,
      feed: desk.facebook.synced,
      comments: synced,
      threads: feed ? threads.length : null,
      feedPosts: feed?.posts.length ?? null,
    },
    now,
  };
}
export type Weekly = ReturnType<typeof weekly>;

// A rectangular, allowlisted export of the same projection rendered in Analytics.
// Never include raw captions, comments, URLs, author fields, private notes or proof.
export function weeklyCSV(w: Weekly) {
  const header = [
    "Week start IST",
    "Week end IST",
    "Station filter",
    "Project filter",
    "Section",
    "Metric or topic",
    "Value",
    "Unit",
    "Day IST",
    "Station",
    "Project",
    "Record title",
    "Posts",
    "Lifetime reactions",
    "Lifetime comments",
    "Lifetime shares",
    "Lifetime interactions",
    "Lifetime views",
    "Unique viewers per post",
    "Coverage",
    "Checked official update",
  ];
  const rows: unknown[][] = [header];
  const safe = (text: string) =>
    /https?:\/\/|(?:access[_ -]?token|bearer|author[_ -]?id|password|api[_ -]?key)\b|(?:\p{Nd}[\s.()+/-]*){10}|\S+@\S+/iu.test(
      text,
    )
      ? "[withheld]"
      : text;
  const prefix = [w.from, w.to, safe(w.station), safe(w.project)];
  function row(...values: unknown[]) {
    const line = [...prefix, ...values];
    while (line.length < header.length) line.push(null);
    rows.push(line);
  }
  const { coverage: c } = w;
  for (const [label, value] of [
    ["Generated UTC", new Date(w.now).toISOString()],
    ["Evidence through IST", w.asAt],
    ["Loaded posts", c.loaded],
    ["First post IST", c.oldest],
    ["Last post IST", c.newest],
    ["Analytics sync UTC", c.analytics],
    ["Feed sync UTC", c.feed],
    ["Latest comment sync UTC", c.comments],
    ["Feed posts", c.feedPosts],
    ["Saved threads", c.threads],
    ["Coverage", w.warnings.join(" ") || "Saved snapshots only"],
  ] as const)
    row("Coverage", label, value);
  for (const [section, metrics] of [
    ["Posts published in week", w.social],
    ["Current replies to comments created in week", w.reply],
    ["Railway evidence", w.metrics],
  ] as const)
    for (const m of metrics) row(section, m.label, m.value, m.unit);
  for (const t of w.topics)
    row(
      "Topic",
      t.topic,
      null,
      null,
      null,
      null,
      null,
      null,
      t.count,
      t.reactions,
      t.comments,
      t.shares,
      t.engagement,
      null,
      null,
      t.partial ? "Partial" : "Known",
    );
  for (const p of w.posts)
    row(
      "Post",
      p.topic,
      null,
      null,
      p.day,
      safe(p.station),
      safe(p.project),
      null,
      1,
      p.reactions,
      p.comments,
      p.shares,
      p.engagement,
      p.views,
      p.unique,
      p.partial ? "Partial" : "Known",
      p.official == null ? null : p.official ? "Yes" : "No",
    );
  for (const e of w.records)
    row(
      "Station record",
      e.label,
      null,
      e.kind,
      e.day,
      safe(e.station),
      e.kind === "Project" ? safe(e.title) : null,
      safe(e.title),
    );
  return "\uFEFF" + rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}
