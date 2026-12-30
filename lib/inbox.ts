import type { CommentThread, Desk, FacebookPost } from "./desk";
import type { PostLabel, attribution } from "./analytics";
import type { analyzeComment } from "./assistant";

export type Snapshot = {
  posts: FacebookPost[];
  threads: Record<string, CommentThread>;
  tags: Record<string, PostLabel> | null;
  sequence: number;
  seen: number;
};
export function inboxRows(
  desk: Desk,
  data: Snapshot,
  match: typeof attribution,
  analyze: typeof analyzeComment,
) {
  const page = desk.facebook.page_id!;
  const linked = new Map(
    desk.items
      .filter(
        (i) =>
          i.kind === "Reply" && i.platform === "Facebook" && i.facebook_comment,
      )
      .map((i) => [i.facebook_comment, i]),
  );
  const active = new Set(
    desk.members
      .filter((m) => m.active && m.role !== "Viewer")
      .map((m) => m.id),
  );
  const known = new Set(desk.directory.map((s) => s.station));
  const distinct = new Set<string>();
  return data.posts
    .flatMap((post) => {
      const thread = data.threads[post.id];
      if (!thread) return [];
      const label = data.tags?.[post.id];
      const stations = label
        ? { keys: label.stations, basis: "Manual" }
        : match(post, page, desk.items, desk.directory);
      const keys = stations.keys.filter((k) => known.has(k));
      return thread.comments.flatMap((comment) => {
        const key = [page, post.id, comment.id].join(":");
        if (distinct.has(key)) return [];
        distinct.add(key);
        const item = linked.get(key);
        const analysis = analyze(comment.text);
        const negative = analysis.tone === "Negative";
        const complaint =
          analysis.intent.includes("Complaint") ||
          ["Mixed", "Concerned"].includes(analysis.tone);
        const team = item?.state === "Shared";
        const pageOnly = !team && comment.replyCheck?.found === true;
        const elapsed =
          team && item?.facebook_delivery === "Sent" && item.facebook_reply_id
            ? Date.parse(item.updated) - Date.parse(comment.created)
            : NaN;
        return [
          {
            key,
            comment,
            post,
            item,
            keys,
            basis: stations.basis,
            analysis,
            negative,
            complaint,
            synced: thread.synced,
            team,
            pageOnly,
            pending: !team && !pageOnly,
            elapsed: Number.isFinite(elapsed) && elapsed >= 0 ? elapsed : null,
            unread: (comment.arrival ?? 0) > data.seen,
            owner:
              comment.assignee && active.has(comment.assignee)
                ? comment.assignee
                : null,
          },
        ];
      });
    })
    .sort(
      (a, b) =>
        b.comment.created.localeCompare(a.comment.created) ||
        a.key.localeCompare(b.key),
    );
}
export type InboxRow = ReturnType<typeof inboxRows>[number];
export function responseStats(rows: InboxRow[]) {
  const times = rows
    .flatMap((r) => (r.elapsed == null ? [] : [r.elapsed]))
    .sort((a, b) => a - b);
  const n = times.length;
  const team = rows.filter((r) => r.team).length;
  const pageOnly = rows.filter((r) => r.pageOnly).length;
  return {
    team,
    pageOnly,
    pending: rows.length - team - pageOnly,
    rate: rows.length
      ? Math.round(((team + pageOnly) * 100) / rows.length)
      : null,
    measured: n,
    median: n
      ? (times[Math.floor((n - 1) / 2)] + times[Math.floor(n / 2)]) / 2
      : null,
  };
}
export function duration(ms: number | null) {
  if (ms == null) return "—";
  if (ms < 60000) return "<1 min";
  const minutes = Math.floor(ms / 60000);
  if (minutes < 60) return minutes + " min";
  if (minutes < 1440)
    return Math.floor(minutes / 60) + "h " + (minutes % 60) + "m";
  return (
    Math.floor(minutes / 1440) + "d " + Math.floor((minutes % 1440) / 60) + "h"
  );
}

export const filters = [
  "All",
  "New",
  "Pending",
  "Replied",
  "Team replied",
  "Page only",
  "Negative",
  "Complaints",
  "Questions",
  "Check source",
  "Flagged",
] as const;
export function matches(r: InboxRow, filter: string) {
  switch (filter) {
    case "New":
      return r.unread;
    case "Pending":
      return r.pending;
    case "Replied":
      return !r.pending;
    case "Team replied":
      return r.team;
    case "Page only":
      return r.pageOnly;
    case "Negative":
      return r.negative;
    case "Complaints":
      return r.complaint;
    case "Questions":
      return r.analysis.question;
    case "Check source":
      return r.analysis.evidence;
    case "Flagged":
      return r.comment.hidden || r.comment.truncated || spam(r.comment.text);
    default:
      return true;
  }
}
export const spam = (text: string) =>
  /(?:https?:\/\/\S+\s*){2}|(?:t\.me|wa\.me)\/|free money|guaranteed income|earn daily|पैसे कमाए|रोज़? कमाएं|double your money/iu.test(
    text,
  );
