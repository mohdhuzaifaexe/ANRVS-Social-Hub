import { ignored, blocked, reviewReason, spam, privateReply } from "./moderation.mjs";
export { spam, privateReply } from "./moderation.mjs";
import type { Item, CommentThread, Desk, FacebookPost } from "./desk";
import type { PostLabel, attribution } from "./analytics";
import type { analyzeComment } from "./assistant";

export type AuthorReview = {
  version: number;
  checked: boolean;
  history: { action: "Checked" | "Undone" | "Changed"; at: string }[];
};

export type Snapshot = {
  campaignLinks?: Record<string, number[]>;
  reviews?: Record<string, AuthorReview>;
  linked: boolean;
  version: number;
  counts: { Page: number; Profile: number; Manual: number };
  manual: {
    postId: string;
    commentId: string;
    version: number;
    synced: string;
    created: string;
  }[];
  posts: FacebookPost[];
  threads: Record<string, CommentThread>;
  tags: Record<string, PostLabel> | null;
  sequence: number;
  seen: number;
};
// A comment can discuss a different route than its parent. Matching the text
// against an empty item list prevents a Hub post link from overriding it.
export function replyStations(
  text: string,
  postMatch: { keys: string[]; basis: string },
  directory: Desk["directory"],
  match: typeof attribution,
) {
  const found = match({ id: "", link: "", text }, "", [], directory);
  const useComment = found.keys.length > 0 || found.basis === "Ambiguous name";
  const keys = useComment ? found.keys : postMatch.keys;
  const changed =
    useComment &&
    postMatch.keys.length > 0 &&
    (keys.length !== postMatch.keys.length ||
      keys.some((k) => !postMatch.keys.includes(k)));
  return {
    keys,
    changed,
    basis: useComment ? "Comment" : "Post · " + postMatch.basis,
    stationHint: changed
      ? "The comment mentions a different station or route than the post. Check the station."
      : useComment
        ? keys.length === 1
          ? "Station suggested from the comment."
          : "Multiple or ambiguous stations. Choose one."
        : "No station identified in the comment. Check the post before choosing.",
  };
}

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
  const rows = data.posts
    .flatMap((post) => {
      const thread = data.threads[post.id];
      if (!thread) return [];
      const label = data.tags?.[post.id];
      const stations = label
        ? { keys: label.stations, basis: "Manual" }
        : match(post, page, desk.items, desk.directory);
      const keys = stations.keys.filter((k) => known.has(k));
      return thread.comments.flatMap((comment) => {
        if (comment.own) return [];
        const key = [page, post.id, comment.id].join(":");
        if (distinct.has(key)) return [];
        distinct.add(key);
        const item = linked.get(key);
        const reason = reviewReason(comment, thread.comments);
        const analysis = analyze(comment.text, post.text);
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
            review: data.reviews?.[post.id + ":" + comment.id],
            reason,
            ignored: ignored(comment),
            profileVersion: data.version,
            comment,
            post,
            item,
            ...replyStations(
              comment.text,
              { keys, basis: stations.basis },
              desk.directory,
              match,
            ),
            analysis,
            negative,
            complaint,
            synced: thread.synced,
            team,
            pageOnly,
            pending: !ignored(comment) && !team && !pageOnly,
            priority:
              !ignored(comment) && !reason && !team &&
              !pageOnly &&
              (complaint || analysis.question) &&
              !comment.hidden &&
              !analysis.sensitive &&
              !spam(comment.text),
            repeat: false,
            elapsed: Number.isFinite(elapsed) && elapsed >= 0 ? elapsed : null,
            unread: !ignored(comment) && (comment.arrival ?? 0) > data.seen,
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
  // Similar words on different comments never prove who wrote them.
  const first = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
    const c = row.comment;
    if (ignored(c) || c.truncated || c.hidden || row.analysis.sensitive) continue;
    const text = c.text
      .normalize("NFC")
      .toLowerCase()
      .replace(/[\s\p{P}]+/gu, " ")
      .trim();
    if (text.length < 12) continue;
    const key = row.post.id + ":" + text;
    const other = first.get(key);
    if (other) row.repeat = other.repeat = true;
    else first.set(key, row);
  }
  return rows;
}
export type InboxRow = ReturnType<typeof inboxRows>[number];
export const authorViews = ["All authors", "ID missing", "ID available", "Unchecked", "Checked by me", "Recheck author"] as const;
export type AuthorView = (typeof authorViews)[number];

export function authorMatches(
  row: InboxRow,
  view: AuthorView,
) {
  if (row.comment.own) return false;
  switch (view) {
    case "All authors":
      return true;
    case "ID missing":
      return row.comment.authorUnknown !== false;
    case "ID available":
      return row.comment.authorUnknown === false;
    case "Checked by me":
      return row.review?.checked === true;
    case "Unchecked":
      return !row.review?.checked;
    case "Recheck author":
      return !row.review?.checked && row.review?.history[0]?.action === "Changed";
  }
}

export function responseStats(rows: InboxRow[]) {
  rows = rows.filter((r) => !r.ignored);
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
  "Needs review",
  "Ignored",
  "New",
  "Pending",
  "Priority",
  "No reply found",
  "Needs check",
  "Incomplete",
  "24h+",
  "Repeat text",
  "Replied",
  "Team replied",
  "Page only",
  "Negative",
  "Complaints",
  "Questions",
  "Check source",
  "Flagged",
] as const;
export function matches(r: InboxRow, filter: string, now = Date.now()) {
  if (filter === "Ignored") return r.ignored;
  if (r.ignored) return false;
  if (filter === "Needs review") return !!r.reason;
  switch (filter) {
    case "New":
      return r.unread;
    case "Pending":
      return r.pending;
    case "Priority":
      return r.priority;
    case "No reply found":
      return checkState(r, now) === "clear";
    case "Needs check":
      return needsCheck(r, now);
    case "Incomplete":
      return checkState(r, now) === "partial";
    case "24h+":
      return r.pending && now - Date.parse(r.comment.created) >= DAY;
    case "Repeat text":
      return r.repeat;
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
const DAY = 86400000;
export function checkState(r: InboxRow, now: number) {
  if (r.team) return "team";
  if (r.pageOnly) return "matched";
  const check = r.comment.replyCheck;
  if (!check) return "unchecked";
  if (check.complete !== true) return "partial";
  const age = now - Date.parse(check.checked);
  return age >= 0 && age < DAY ? "clear" : "stale";
}
export function needsCheck(r: InboxRow, now: number) {
  return r.pending && checkState(r, now) !== "clear";
}
export type CheckScope = "needed" | "pending" | "all";
export function replyBatches(rows: InboxRow[], scope: CheckScope, now: number) {
  const groups = new Map<
    string,
    { postId: string; synced: string; commentIds: string[] }
  >();
  for (const r of rows) {
    if (
      r.ignored || r.team ||
      (scope === "needed" && !needsCheck(r, now)) ||
      (scope === "pending" && !r.pending)
    )
      continue;
    const postId = r.post.id;
    let group = groups.get(postId);
    if (!group) {
      group = { postId, synced: r.synced, commentIds: [] };
      groups.set(postId, group);
    }
    group.commentIds.push(r.comment.id);
  }
  return Array.from(groups.values()).flatMap((group) => {
    const parts = [];
    for (let i = 0; i < group.commentIds.length; i += 4)
      parts.push({ ...group, commentIds: group.commentIds.slice(i, i + 4) });
    return parts;
  });
}
export function orderRows(rows: InboxRow[], order: string) {
  if (order === "old") return rows.slice().reverse();
  if (order !== "priority") return rows;
  const rank = (r: InboxRow) => (r.priority ? 0 : r.pending ? 1 : 2);
  return rows
    .slice()
    .sort(
      (a, b) =>
        rank(a) - rank(b) || a.comment.created.localeCompare(b.comment.created),
    );
}

export const batchLimit = 10;
export const batchBodyLimit = 1200;

// Batch preparation never creates follow-ups. The single-thread flow remains
// available for uncertain, sensitive or previously answered comments.
export function batchEligible(comment: InboxRow["comment"], now: number) {
  if (comment.own || blocked(comment) || privateReply(comment.text)) return false;
  const check = comment.replyCheck;
  if (!check || check.found !== false || check.complete !== true) return false;
  const age = now - Date.parse(check.checked);
  return (
    age >= 0 &&
    age < DAY &&
    !!comment.text.trim() &&
    !comment.hidden &&
    !comment.truncated &&
    !spam(comment.text)
  );
}

export function selectable(row: InboxRow, now: number) {
  return (
    row.pending &&
    !row.item &&
    !row.analysis.sensitive &&
    batchEligible(row.comment, now)
  );
}

export function batchSelection(
  rows: InboxRow[],
  selected: string[],
  now: number,
) {
  const keys = new Set(selected);
  for (const row of rows) {
    if (keys.size >= batchLimit) break;
    if (selectable(row, now)) keys.add(row.key);
  }
  return [...keys];
}

export function batchSuggestion(row: InboxRow) {
  const { analysis, comment } = row;
  const text = comment.text.trim();
  if (blocked(comment) || analysis.sensitive || comment.hidden || comment.truncated || spam(text))
    return "";
  // Only use phrases from a fixed vocabulary. Never quote a name, promise
  // service or copy an unverified claim from a comment into a suggestion.
  if (
    analysis.intent === "Feedback" &&
    !analysis.evidence &&
    !analysis.question
  ) {
    if (
      /^(?:बहुत (?:अच्छा|बढ़िया)|शानदार|अति उत्तम|बहुत खूब|very nice|excellent|great work|good work|nice|bahut badhiya|बहुत सुंदर)[.!।\s🙏👍]*$/iu.test(
        text,
      )
    )
      return "आपके प्रोत्साहन के लिए बहुत धन्यवाद। 🙏";
    if (
      /टांडा|टाण्डा|टाँडा|\btanda\b/iu.test(text) &&
      /बस्ती|\bbasti\b/iu.test(text) &&
      /जोड़|लाइन|संपर्क|\b(?:line|connect|jod)\b/iu.test(text) &&
      !/नहीं|विरोध|\b(?:no|not|nahi|nhi)\b/iu.test(text)
    )
      return "टांडा–बस्ती रेल संपर्क पर अपनी बात रखने के लिए धन्यवाद। इस मार्ग से आपकी किस रोज़ाना की यात्रा में सबसे ज़्यादा सुविधा होगी?";
    if (
      /(?:आरओ|पेयजल|पानी|\b(?:ro|paani|pani)\b)/iu.test(text) &&
      /लगव|लगाय|लगा[एई]|चाहि|\b(?:lagwa\w*|laga\w*|chahiye)\b/iu.test(text) &&
      !/नहीं|\b(?:nahi|nhi)\b/iu.test(text)
    )
      return "पेयजल की सुविधा का सुझाव देने के लिए धन्यवाद। कृपया स्टेशन और प्लेटफॉर्म बताएं जहाँ इसकी सबसे ज़्यादा ज़रूरत है।";
  }
  return analysis.reply.replace("टिकट या पीएनआर", "टिकट की निजी जानकारी");
}

export function replyWarnings(
  bodies: string[],
  items: Pick<Item, "kind" | "platform" | "body">[],
) {
  const normalize = (body: string) =>
    body
      .normalize("NFC")
      .toLowerCase()
      .replace(/[\p{P}\s]+/gu, " ")
      .trim();
  const existing = new Set(
    items
      .filter((i) => i.kind === "Reply" && i.platform === "Facebook")
      .map((i) => normalize(i.body)),
  );
  const keys = bodies.map(normalize);
  return keys.map((key, i) => {
    if (!key) return "";
    const other = keys.findIndex((k, j) => k === key && j !== i);
    if (other >= 0)
      return (
        "Same wording as reply " + (other + 1) + ". Check each conversation."
      );
    return existing.has(key)
      ? "This wording already appears in another Facebook reply in the Hub."
      : "";
  });
}
