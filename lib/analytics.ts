import type { FacebookPost, Item, Station } from "./desk";

export type InsightPeriod = "week" | "days_28";
export type PageValue = { value: number; end: string };
type Metrics = { views: PageValue | null; unique: PageValue | null };
type PerformancePost = Omit<FacebookPost, "photo"> & {
  views: number | null;
  unique: number | null;
};
export type AnalyticsSnapshot = {
  asOf: string;
  followers: number | null;
  week: Metrics;
  days_28: Metrics;
  posts: PerformancePost[];
};
export const interactions = ["reactions", "comments", "shares"] as const;
export type Stat =
  (typeof interactions)[number] | "views" | "unique" | "engagement";
export const labels: Record<Stat, string> = {
  engagement: "Interactions",
  reactions: "Reactions",
  comments: "Comments",
  shares: "Shares",
  views: "Views",
  unique: "Unique viewers",
};
const dayMs = 86400000;
function dateIST(ms: number) {
  return new Date(ms + 330 * 60000).toISOString().slice(0, 10);
}
const clean = (s: string) =>
  " " +
  s
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim() +
  " ";

function attribution(
  post: PerformancePost,
  page: string,
  items: Item[],
  stations: Station[],
) {
  const code = post.id.split("_").pop();
  const canonical = "https://www.facebook.com/" + page + "/posts/" + code;
  const candidates = items.filter(
    (i) =>
      i.state === "Shared" && i.platform === "Facebook" && i.kind === "Post",
  );
  const byId = candidates.filter(
    (i) =>
      i.facebook_post_id === page + "_" + code ||
      (i.facebook_post_id === code && i.permalink === canonical),
  );
  const linked = byId.length
    ? byId
    : candidates.filter(
        (i) =>
          !i.facebook_post_id &&
          (i.permalink === post.link || i.permalink === canonical),
      );
  if (linked.length) {
    const keys = new Set(linked.map((i) => i.station));
    if (keys.size === 1) return { key: linked[0].station, basis: "Hub" };
    return { key: "", basis: "Conflicting links" };
  }
  const text = clean(post.text.replace(/https?:\/\/\S+/giu, " "));
  const mentions = stations.filter((s) =>
    [s.name, s.hindi, s.station].some((label) => {
      const alias = clean(label.replace(/\s+(?:junction|जंक्शन)$/iu, ""));
      return alias.trim().length >= 3 && text.includes(alias);
    }),
  );
  if (mentions.length === 1)
    return { key: mentions[0].station, basis: "Caption" };
  return { key: "", basis: mentions.length ? "Multiple stations" : "No match" };
}

export function measure(post: PerformancePost) {
  const counts = interactions.map((s) => post[s]).filter((n) => n != null);
  return {
    engagement: counts.length ? counts.reduce((a, b) => a + b, 0) : null,
    partial: counts.length !== 3,
  };
}
export function summarize(rows: PerformancePost[]) {
  const result = {
    reactions: null as number | null,
    comments: null as number | null,
    shares: null as number | null,
  };
  for (const stat of interactions)
    for (const p of rows)
      if (p[stat] != null) result[stat] = (result[stat] ?? 0) + p[stat];
  const values = Object.values(result).filter((n) => n != null);
  return {
    ...result,
    engagement: values.length ? values.reduce((a, b) => a + b, 0) : null,
    partial: rows.some((p) => measure(p).partial),
    count: rows.length,
  };
}
export function performance(
  report: AnalyticsSnapshot,
  page: string,
  items: Item[],
  stations: Station[],
  days: 7 | 28,
  filter: string,
  sort: Stat,
) {
  const asOf = Date.parse(report.asOf);
  const last = dateIST(asOf);
  const dates = Array.from({ length: days }, (_, i) =>
    dateIST(asOf - (days - i - 1) * dayMs),
  );
  const available = report.posts
    .filter(
      (p) =>
        Date.parse(p.published) <= asOf &&
        dateIST(Date.parse(p.published)) >= dates[0],
    )
    .map((p) => {
      const { key, basis } = attribution(p, page, items, stations);
      return {
        ...p,
        ...measure(p),
        day: dateIST(Date.parse(p.published)),
        key,
        basis,
        station: stations.find((s) => s.station === key)?.name ?? "Unassigned",
      };
    });
  const rows = available
    .filter((r) => filter === "*" || r.key === filter)
    .sort(
      (a, b) =>
        (b[sort] ?? -1) - (a[sort] ?? -1) ||
        b.published.localeCompare(a.published),
    );
  const byDay = dates.map((day) => ({
    day,
    ...summarize(rows.filter((r) => r.day === day)),
  }));
  const groups = [...new Set(available.map((p) => p.key))]
    .map((key) => {
      const members = available.filter((p) => p.key === key);
      return { key, name: members[0].station, ...summarize(members) };
    })
    .sort((a, b) => (b.engagement ?? -1) - (a.engagement ?? -1));
  return {
    rows,
    groups,
    byDay,
    summary: summarize(rows),
    from: dates[0],
    to: last,
  };
}

// Guard spreadsheet formulas even behind whitespace or control characters.
function cell(value: unknown) {
  let s = String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ");
  if (/^[\s\p{Cf}]*[=+@\-＝＋＠－]/u.test(s)) s = "'" + s;
  return '"' + s.replaceAll('"', '""') + '"';
}
export function exportCSV(
  report: AnalyticsSnapshot,
  page: string,
  data: ReturnType<typeof performance>,
  period: InsightPeriod,
) {
  const window = report[period];
  const header = [
    "Page",
    "Snapshot UTC",
    "Post window start IST",
    "Post window end IST",
    "Post",
    "Published IST",
    "Station",
    "Basis",
    "Caption",
    "Reactions",
    "Comments",
    "Shares",
    "Known interactions",
    "Coverage",
    "Post views",
    "Post unique viewers",
    "Link",
    "Followers at sync",
    "Page period",
    "Page content views",
    "Views period end UTC",
    "Page unique viewers",
    "Unique period end UTC",
  ];
  const rows = data.rows.map((p) => [
    "Page " + page,
    report.asOf,
    data.from,
    data.to,
    "Post " + p.id,
    new Date(Date.parse(p.published) + 330 * 60000)
      .toISOString()
      .slice(0, 19)
      .replace("T", " "),
    p.station,
    p.basis,
    p.text,
    p.reactions,
    p.comments,
    p.shares,
    p.engagement,
    p.engagement === null ? "Missing" : p.partial ? "Partial" : "Complete",
    p.views,
    p.unique,
    p.link,
    report.followers,
    period,
    window.views?.value,
    window.views?.end,
    window.unique?.value,
    window.unique?.end,
  ]);
  return (
    "\ufeff" +
    [header, ...rows].map((row) => row.map(cell).join(",")).join("\r\n") +
    "\r\n"
  );
}
