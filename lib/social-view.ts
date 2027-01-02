import type { IGSnapshot, IGView } from "./instagram";
import type { InboxRow } from "./inbox";
import { privateReply, spam } from "./moderation.mjs";

type Post = IGSnapshot["media"][number];
type Metrics = Pick<Post, "type" | "date" | "reported" | "likes" | "checked" | "partial"> & {
  imported: number | null;
};

export function reportFor(view: IGView) {
  const s = view.snapshot;
  if (!s) return null;
  return {
    synced: s.synced,
    expires: s.expires,
    limited: s.limited,
    mode: view.mode,
    media: s.media.map(({ type, date, reported, likes, comments, checked, partial }): Metrics => ({
      type,
      date,
      reported,
      likes,
      checked,
      partial,
      imported: comments?.length ?? null,
    })),
  };
}

export function instagramStats(media: Metrics[], days: number, now: number) {
  const day = 86400000;
  const midnight = Math.floor((now + 19800000) / day) * day - 19800000;
  const posts = media.filter(
    (m) =>
      !days ||
      (Date.parse(m.date) >= midnight - (days - 1) * day && Date.parse(m.date) < midnight + day),
  );
  function metric(key: "likes" | "reported" | "imported", group = posts) {
    const known = group.flatMap((m) => (m[key] == null ? [] : [m[key]]));
    return { sum: known.length ? known.reduce((n, x) => n + x, 0) : null, known: known.length };
  }
  const formats = ["IMAGE", "CAROUSEL_ALBUM", "VIDEO", "UNSUPPORTED"].flatMap((type) => {
    const group = posts.filter((m) => m.type === type);
    return group.length
      ? [
          {
            type,
            count: group.length,
            likes: metric("likes", group),
            reported: metric("reported", group),
          },
        ]
      : [];
  });
  return {
    count: posts.length,
    likes: metric("likes"),
    reported: metric("reported"),
    imported: metric("imported"),
    formats,
    partial: posts.filter((m) => m.partial).length,
  };
}

export function canDraftIG(text: string) {
  return (
    !!text.trim() &&
    text !== "[Private details or link hidden]" &&
    Array.from(text).length < 500 &&
    !privateReply(text) &&
    !spam(text)
  );
}

export type Conversation = {
  key: string;
  platform: "Facebook" | "Instagram";
  text: string;
  post: string;
  date: string;
  link?: string | null;
  facebookKey?: string;
  review: boolean;
};

// A cross-platform view is not a second moderation or delivery path.
export function conversations(facebook: InboxRow[], instagram: IGSnapshot | null) {
  const rows: Conversation[] = [];
  for (const r of facebook) {
    if (r.ignored || r.comment.own || r.comment.hidden) continue;
    const review =
      !!r.reason || r.analysis.sensitive || r.comment.truncated || privateReply(r.comment.text);
    rows.push({
      key: "fb:" + r.key,
      platform: "Facebook",
      facebookKey: r.key,
      review,
      text: review ? "Review this comment in Facebook tools" : r.comment.text,
      post: r.post.text,
      date: r.comment.created,
    });
  }
  if (instagram)
    for (const m of instagram.media) {
      for (const c of m.comments ?? []) {
        const review = !canDraftIG(c.text);
        rows.push({
          key: ["ig", instagram.account.id, m.id, c.id].join(":"),
          platform: "Instagram",
          text: review ? "Check the original on Instagram" : c.text,
          date: c.date,
          post: m.caption,
          link: m.link,
          review,
        });
      }
    }
  return rows.sort((a, b) => Date.parse(b.date) - Date.parse(a.date) || a.key.localeCompare(b.key));
}
