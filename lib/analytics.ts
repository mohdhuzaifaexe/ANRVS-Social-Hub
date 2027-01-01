import type { FacebookPost, Item, Station, Entry } from "./desk";

export type InsightPeriod = "week" | "days_28";
export type PageValue = { value: number; end: string };
type Metrics = { views: PageValue | null; unique: PageValue | null };
type PerformancePost = Omit<FacebookPost, "photo"> & {
  views: number | null;
  unique: number | null;
};
export type PostLabel = { stations: string[]; project: string | null };
export type AnalyticsSnapshot = {
  tags?: Record<string, PostLabel>;
  history?: { day: string; followers: number }[];
  more?: boolean;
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

// Aliases are scoped to permanent keys. Short station codes alone can be common words.
const aliases: Record<string, string[]> = {
  Tanda: ["टाण्डा", "टाडा", "टाँडा", "Taanda"],
  "Akbarpur Junction": ["अकबर पुर", "Akbar pur", "अकबरपूर"],
  Katehari: ["कटेहरी", "कटेहड़ी", "कटेहरि", "कटहरी", "Katehri", "Katehary"],
  Malipur: ["मालिपुर", "माली पुर", "Maalipur", "Mali pur"],
  Surapur: ["सुरापुर", "Sura pur", "Soorapur"],
  Jafarganj: ["जफरगंज", "जाफरगंज", "जाफ़रगंज", "Jafar ganj", "Zafarganj"],
};
export function projects(log: Entry[]) {
  const result = new Map<string, Entry>();
  for (const row of log)
    if (
      row.kind === "Project" &&
      (result.get(row.topic)?.revision ?? 0) < row.revision
    )
      result.set(row.topic, row);
  return [...result.values()].sort((a, b) => a.title.localeCompare(b.title));
}
function topic(text: string) {
  const s = clean(text);
  if (
    /(?:कॉर्ड|कार्ड|कोर्ड|काड|chord|cord)\s*(?:रेल\s*|rail\s*)?(?:लाइन|line)/u.test(
      s,
    )
  )
    return "Chord line";
  if (/ठहराव|स्टॉपेज| stoppages? | thahra[vw] | halt /u.test(s))
    return "Train stops";
  if (/नई (?:रेल )?लाइन|new (?:rail )?line/u.test(s)) return "New lines";
  if (/बहाल|यात्री ट्रेन|मेमू| memu | passenger | restart /u.test(s))
    return "Passenger services";
  if (
    /प्लेटफॉर्म|शौचालय|लिफ्ट|इंडिकेटर|पेयजल|सुविधा| platform | toilet | indicator | lift /u.test(
      s,
    )
  )
    return "Station facilities";
  return "Other";
}

export function linkedPosts(
  post: Pick<FacebookPost, "id" | "link">,
  page: string,
  items: Item[],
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
  return byId.length
    ? byId
    : candidates.filter(
        (i) =>
          !i.facebook_post_id &&
          (i.permalink === post.link || i.permalink === canonical),
      );
}

export function attribution(
  post: Pick<FacebookPost, "id" | "text" | "link">,
  page: string,
  items: Item[],
  stations: Station[],
) {
  const linked = linkedPosts(post, page, items);
  if (linked.length) {
    const keys = new Set(linked.map((i) => i.station));
    if (keys.size === 1) return { keys: [linked[0].station], basis: "Hub" };
    return { keys: [], basis: "Conflicting links" };
  }
  const text = clean(post.text.replace(/https?:\/\/\S+/giu, " "));
  const matched = new Map<string, string[]>();
  for (const s of stations) {
    for (const label of [
      s.name,
      s.hindi,
      ...(aliases[s.station] ?? []),
      ...(Object.hasOwn(aliases, s.station) ? [s.station] : []),
    ]) {
      const alias = clean(label.replace(/\s+(?:junction|जंक्शन)$/iu, ""));
      if (alias.trim().length >= 3 && text.includes(alias)) {
        matched.set(alias, [
          ...new Set([...(matched.get(alias) ?? []), s.station]),
        ]);
      }
    }
  }
  // A chord-line heading can be followed by demands about other stations.
  // Prefer an explicit route in that clause over incidental mentions below.
  const heading = post.text
    .slice(0, 300)
    .split(/[।.!?;\n]/u)
    .find((part) => topic(part) === "Chord line" && /[-–—]/u.test(part));
  if (heading) {
    const route = clean(heading.replace(/https?:\/\/\S+/giu, " "));
    const names = [...matched]
      .filter(([name, ids]) => ids.length === 1 && route.includes(name))
      .sort(([a], [b]) => route.indexOf(a) - route.indexOf(b));
    const routeKeys = [...new Set(names.map(([, ids]) => ids[0]))];
    if (routeKeys.length >= 2)
      return { keys: routeKeys, basis: "Caption route" };
  }
  const keys = [
    ...new Set(
      [...matched.values()].filter((list) => list.length === 1).flat(),
    ),
  ];
  return {
    keys,
    basis:
      keys.length > 1
        ? "Multiple stations"
        : keys.length
          ? "Caption"
          : matched.size
            ? "Ambiguous name"
            : "No match",
  };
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
  log: Entry[] = [],
  project = "*",
  archive = false,
) {
  const asOf = Date.parse(report.asOf);
  const last = dateIST(asOf);
  const daysAgo = (n: number) => dateIST(asOf - n * dayMs);
  const dates = Array.from({ length: days }, (_, i) => daysAgo(days - i - 1));
  const previousFrom = daysAgo(2 * days - 1);
  const names = new Map(stations.map((s) => [s.station, s.name]));
  const directory = projects(log);
  const all = report.posts
    .filter((p) => Date.parse(p.published) <= asOf)
    .map((p) => {
      const label = report.tags?.[p.id];
      const match = label
        ? { keys: label.stations, basis: "Manual" }
        : attribution(p, page, items, stations);
      const keys = match.keys.filter((k) => names.has(k));
      const railway = directory.find((t) => t.topic === label?.project);
      return {
        ...p,
        ...measure(p),
        day: dateIST(Date.parse(p.published)),
        keys,
        basis: keys.length < match.keys.length ? "Check station" : match.basis,
        station: keys.map((k) => names.get(k)).join(" · ") || "Unassigned",
        project: railway?.topic ?? "",
        projectName: railway?.title ?? "",
        topic: topic(p.text),
      };
    });
  const oldest = all.reduce((min, p) => (min < p.day ? min : p.day), last);
  const from = archive ? oldest : dates[0];
  const current = all.filter((p) => p.day >= from);
  type Row = (typeof all)[number];
  const matchStation = (r: Row) =>
    filter === "*" ||
    (filter === "" ? !r.keys.length : r.keys.includes(filter));
  const matchProject = (r: Row) => project === "*" || project === r.project;
  const selected = current.filter(matchProject);
  const rows = selected
    .filter(matchStation)
    .sort(
      (a, b) =>
        (b[sort] ?? -1) - (a[sort] ?? -1) ||
        b.published.localeCompare(a.published),
    );
  const byDay = dates.map((day) => ({
    day,
    ...summarize(rows.filter((r) => r.day === day)),
  }));
  function groupsFor(
    source: Row[],
    keys: (p: Row) => string[],
    title: (key: string) => string,
  ) {
    const buckets = new Map<string, Row[]>();
    for (const r of source) {
      for (const key of keys(r)) {
        const members = buckets.get(key) ?? [];
        members.push(r);
        buckets.set(key, members);
      }
    }
    return Array.from(buckets, ([key, members]) => {
      const result = summarize(members);
      return {
        key,
        name: title(key),
        ...result,
        average:
          result.engagement === null || result.partial
            ? null
            : Math.round((result.engagement / result.count) * 10) / 10,
      };
    }).sort((a, b) => (b.engagement ?? -1) - (a.engagement ?? -1));
  }
  const groups = groupsFor(
    selected,
    (r) => (r.keys.length ? r.keys : [""]),
    (key) => names.get(key) ?? "Unassigned",
  );
  const railways = groupsFor(
    current.filter(matchStation),
    (r) => [r.project],
    (key) => directory.find((t) => t.topic === key)?.title ?? "No project",
  );
  const content = groupsFor(
    rows,
    (r) => [r.topic],
    (key) => key,
  ).sort((a, b) => (b.average ?? -1) - (a.average ?? -1));
  const previous = summarize(
    all.filter(
      (r) =>
        r.day >= previousFrom &&
        r.day < dates[0] &&
        matchStation(r) &&
        matchProject(r),
    ),
  );
  const limited = report.more ?? report.posts.length >= 25;
  return {
    rows,
    groups,
    railways,
    content,
    byDay,
    summary: summarize(rows),
    from,
    to: last,
    previous,
    previousFrom,
    previousTo: daysAgo(days),
    incomplete: limited && (archive || oldest >= from),
    limitedComparison: limited && oldest >= previousFrom,
    archive,
    directory,
    oldest,
    total: current.length,
    overlap: selected.some((p) => p.keys.length > 1),
  };
}
export function growth(report: AnalyticsSnapshot, days: 7 | 28) {
  const from = dateIST(Date.parse(report.asOf) - (days - 1) * dayMs);
  const points = (report.history ?? []).filter((p) => p.day >= from);
  if (!points.length && report.followers != null)
    points.push({
      day: dateIST(Date.parse(report.asOf)),
      followers: report.followers,
    });
  return {
    points,
    change:
      points.length < 2
        ? null
        : points[points.length - 1].followers - points[0].followers,
  };
}

// Guard spreadsheet formulas even behind whitespace or control characters.
export function cell(value: unknown) {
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
    "Railway project",
    "Estimated topic",
    "Post selection",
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
    p.projectName,
    p.topic,
    data.archive ? "All loaded" : "Date window",
  ]);
  return (
    "\ufeff" +
    [header, ...rows].map((row) => row.map(cell).join(",")).join("\r\n") +
    "\r\n"
  );
}
