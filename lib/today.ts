import { attribution, linkedPosts, type AnalyticsSnapshot } from "./analytics";
import { analyzeComment } from "./assistant";
import { dayLabel, indiaDay, plusDays } from "./calendar";
import { idea, promptFor, type Desk, type Entry, type Item } from "./desk";
import { reviewerLabel } from "./editorial";
import { independentlyReviewed, isClosed, latestRecords, readyForReview } from "./evidence";
import { inboxRows, type Snapshot } from "./inbox";
import { labels } from "./moderation.mjs";
import { themes } from "./reply-guide";

export type Target =
  | { kind: "tracker" }
  | { kind: "comment"; key: string }
  | { kind: "station"; station: string; topic?: string }
  | { kind: "review"; item: Item };
export type Task = { id: string; title: string; why: string; target: Target };
const norm = (text: string) =>
  text
    .normalize("NFC")
    .toLowerCase()
    .replace(/https?:\/\/\S+|#[\p{L}\p{M}_0-9]+/gu, " ")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();

function subjects(text: string) {
  const found = new Set<string>(themes(text));
  if (/शेड|बैठने|seating|shelter/iu.test(text)) found.add("Seating");
  if (/पहुँच|पहुंच|आने-जाने|station access/iu.test(text)) found.add("Access");
  if (/टिकट|ticket/iu.test(text)) found.add("Tickets");
  if (/सुविधा|amenities|facilities/iu.test(text)) found.add("Amenities");
  return found;
}

function questions(
  desk: Desk,
  feed: Snapshot | null,
  report: AnalyticsSnapshot | null,
  records: Entry[],
  today: string,
) {
  const start = plusDays(today, -6),
    month = plusDays(today, -27);
  const posts = desk.items.filter((i) => i.kind === "Post");
  const linked = new Set<number>();
  const seen = new Set<string>();
  type Post = { day: string; keys: string[]; text: string; title: string; saved: boolean };
  const history: Post[] = [];
  const page = desk.facebook.page_id;
  if (page)
    for (const p of [...(feed?.posts ?? []), ...(report?.posts ?? [])]) {
      if (seen.has(p.id) || !Number.isFinite(Date.parse(p.published))) continue;
      seen.add(p.id);
      const connections = linkedPosts(p, page, posts);
      for (const i of connections) linked.add(i.id);
      const tagged = report?.tags?.[p.id] ?? feed?.tags?.[p.id];
      const keys = tagged?.stations ?? attribution(p, page, posts, desk.directory).keys;
      history.push({
        day: indiaDay(Date.parse(p.published)),
        keys,
        text: p.text,
        title: connections.length === 1 ? connections[0].title : "",
        saved: true,
      });
    }
  for (const i of posts) {
    if (linked.has(i.id) || !Number.isFinite(Date.parse(i.updated))) continue;
    history.push({
      day: indiaDay(Date.parse(i.updated)),
      keys: [i.station],
      text: i.body,
      title: i.title,
      saved: i.state === "Shared",
    });
  }
  return desk.directory
    .flatMap((station, index) => {
      const key = station.station;
      const relevant = history.filter(
        (p) => p.keys.includes(key) && p.day <= today && (!p.saved || p.day >= month),
      );
      const published = relevant.filter((p) => p.saved && p.day >= month);
      const [title, question] = promptFor(station);
      const topics = subjects(question);
      const same = (p: Post) =>
        norm(p.title) === norm(title) ||
        norm(p.text).includes(norm(question)) ||
        [...subjects(p.title + " " + p.text)].some((topic) => topics.has(topic));
      const matches = relevant.filter((p) => same(p));
      // Don't compete with open work, even if it was started more than a week ago.
      if (matches.some((p) => !p.saved)) return [];
      const latest = matches
        .map((p) => p.day)
        .sort()
        .at(-1);
      const repeat = !!latest && latest >= start;
      // Use a fresh document about this exact subject. Re-checking an older
      // document or editing a note cannot by itself justify another question.
      const proof = repeat
        ? records.find((e) => {
            if (
              e.station !== key ||
              isClosed(e.status) ||
              !independentlyReviewed(e) ||
              !e.document_date ||
              e.document_date <= latest! ||
              e.document_date > today ||
              !e.proof?.reviewed_at ||
              !Number.isFinite(Date.parse(e.proof.reviewed_at)) ||
              indiaDay(Date.parse(e.proof.reviewed_at)) < e.document_date ||
              indiaDay(Date.parse(e.proof.reviewed_at)) > today ||
              ["Petition", "Field report", "Survey"].includes(e.proof.claim_type)
            )
              return false;
            return norm(e.title) === norm(title);
          })
        : undefined;
      if (repeat && !proof) return [];
      const draft = idea(index, "Facebook", desk.directory);
      const planned = posts.some(
        (i) => i.station === key && i.state !== "Shared" && i.due?.startsWith(today),
      );
      return [
        {
          station,
          question,
          draft,
          proof: proof ? { topic: proof.topic } : undefined,
          planned,
          count: published.length,
          last:
            published
              .map((p) => p.day)
              .sort()
              .at(-1) ?? "",
          open: relevant.filter((p) => !p.saved).length,
        },
      ];
    })
    .sort(
      (a, b) =>
        a.count - b.count ||
        Number(a.planned) - Number(b.planned) ||
        a.open - b.open ||
        a.last.localeCompare(b.last),
    );
}

export function todayBoard(
  desk: Desk,
  inbox: Snapshot | null,
  analytics: AnalyticsSnapshot | null,
  today: string,
) {
  const records = latestRecords(desk.log).filter((e) => e.tracker?.operation !== "Archive");
  const rows =
    inbox && desk.facebook.page_id ? inboxRows(desk, inbox, attribution, analyzeComment) : [];
  const visible = rows.filter((r) => !r.ignored && !r.comment.hidden && !r.comment.own);
  const available = new Set(visible.map((r) => r.key));
  const names = new Map(desk.directory.map((s) => [s.station, s.name]));
  const urgent: Task[] = visible
    .filter((r) => r.reason || (!r.comment.moderation && r.analysis.sensitive))
    .reverse()
    .map((r) => ({
      id: "comment/" + r.key,
      title: r.keys.map((k) => names.get(k)).join(" · ") || "Unassigned comment",
      why:
        (r.reason ? labels[r.reason] : "Sensitive comment") +
        " · " +
        dayLabel(indiaDay(Date.parse(r.comment.created))),
      target: { kind: "comment", key: r.key },
    }));
  const follow: Task[] = [];
  const ordered = records
    .slice()
    .sort(
      (a, b) =>
        (a.follow_up ?? "9999").localeCompare(b.follow_up ?? "9999") ||
        Date.parse(b.updated) - Date.parse(a.updated),
    );
  for (const e of ordered) {
    const p = e.proof;
    const correction = p?.original_post && p.correction_url && p.original_post !== p.correction_url;
    const open = !isClosed(e.status);
    const response = open && p?.claim_type === "Railway response";
    const due = open && e.follow_up && e.follow_up <= today;
    if (!correction && !response && !due) continue;
    const reasons = [names.get(e.station) ?? e.station];
    if (correction) reasons.push("Correction linked");
    if (due)
      reasons.push(e.follow_up === today ? "Due today" : "Overdue since " + dayLabel(e.follow_up!));
    if (response)
      reasons.push(
        independentlyReviewed(e) ? "Railway response reviewed" : "Check response source",
      );
    (correction ? urgent : follow).push({
      id: "record/" + e.topic,
      title: e.title,
      why: reasons.join(" · "),
      target: { kind: "station", station: e.station, topic: e.topic },
    });
  }
  const reviews: Task[] = desk.items
    .filter(
      (i) =>
        i.state === "In review" &&
        !i.comment_blocked &&
        (!i.facebook_comment || available.has(i.facebook_comment)),
    )
    .sort((a, b) => Date.parse(a.updated) - Date.parse(b.updated) || a.id - b.id)
    .map((item) => ({
      id: "review/" + item.id,
      title:
        item.kind === "Reply" ? "Reply · " + (names.get(item.station) ?? item.station) : item.title,
      why:
        item.platform +
        " · Since " +
        dayLabel(indiaDay(Date.parse(item.updated))) +
        (item.reviewer_id ? " · Reviewer · " + reviewerLabel(desk, item)
          : item.author === desk.me.id ? " · Needs another reviewer" : ""),
      target: { kind: "review", item },
    }));
  return { urgent, follow, reviews, questions: questions(desk, inbox, analytics, records, today) };
}

// Local edits omit Tracker metadata. Carry only the ID from the latest import,
// while the current revision determines the title, status and reminder.
export function railwayQueues(log: Entry[], today: string, station: string) {
  const imports = new Map(
    latestRecords(log.filter((e) => e.tracker)).map((e) => [e.topic, e.tracker!]),
  );
  const end = plusDays(today, 7);
  const records = latestRecords(log)
    .filter(
      (e) => (!station || e.station === station) && imports.get(e.topic)?.operation !== "Archive",
    )
    .sort(
      (a, b) =>
        (a.follow_up || "9999-12-31").localeCompare(b.follow_up || "9999-12-31") ||
        b.updated.localeCompare(a.updated) ||
        a.topic.localeCompare(b.topic),
    )
    .map((e) => ({
      topic: e.topic,
      station: e.station,
      title: e.title,
      status: e.status,
      due: isClosed(e.status) ? null : e.follow_up,
      external: imports.get(e.topic)?.id,
      waiting: readyForReview(e) && !independentlyReviewed(e),
    }));
  return {
    "Due now": records.filter((r) => r.due && r.due <= today),
    "Next 7 days": records.filter((r) => r.due && r.due > today && r.due <= end),
    "Awaiting review": records.filter((r) => r.waiting),
    "From Tracker": records.filter((r) => r.external),
  };
}
