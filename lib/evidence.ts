import type { Entry } from "./desk";

export function isClosed(status: string) {
  return ["Resolved", "Closed", "Completed"].includes(status);
}

export function latestRecords(log: Entry[]) {
  const byTopic = new Map<string, Entry>();
  for (const e of log) {
    const old = byTopic.get(e.topic);
    if (!old || old.revision < e.revision) byTopic.set(e.topic, e);
  }
  return Array.from(byTopic.values());
}

export function followUps(log: Entry[]) {
  return latestRecords(log)
    .filter(
      (e): e is Entry & { follow_up: string } =>
        !!e.follow_up && !isClosed(e.status),
    )
    .sort(
      (a, b) =>
        a.follow_up.localeCompare(b.follow_up) ||
        a.title.localeCompare(b.title) ||
        a.topic.localeCompare(b.topic),
    );
}

export function followLabel(day: string, today: string) {
  if (day === today) return "Due today";
  if (day < today) return "Overdue";
  return "Upcoming";
}
