import type { Item, Member } from "./desk";

const dayMs = 86400000;
export function indiaDay(now: number) {
  return new Date(now + 330 * 60000).toISOString().slice(0, 10);
}
export function plusDays(day: string, n: number) {
  return new Date(Date.parse(day) + n * dayMs).toISOString().slice(0, 10);
}
export function moveMonth(day: string, n: number) {
  const d = new Date(day);
  const first = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
  const end = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n + 1, 0),
  );
  return plusDays(
    first.toISOString().slice(0, 10),
    Math.min(d.getUTCDate(), end.getUTCDate()) - 1,
  );
}
export function datesFor(day: string, week: boolean) {
  const anchor = week ? day : day.slice(0, 8) + "01";
  const start = plusDays(anchor, -((new Date(anchor).getUTCDay() + 6) % 7));
  const count = week
    ? 7
    : Math.ceil(
        (Date.parse(moveMonth(anchor, 1)) - Date.parse(start)) / (7 * dayMs),
      ) * 7;
  return Array.from({ length: count }, (_, i) => plusDays(start, i));
}
export function dayLabel(day: string) {
  return new Date(day).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}
export function reminder(item: Pick<Item, "due" | "state">, now: number) {
  if (!item.due || item.state === "Shared") return "";
  const ms = Date.parse(item.due + ":00+05:30") - now;
  return ms < 0 ? "Overdue" : ms <= dayMs ? "Next 24h" : "";
}
export function manager(me: Member) {
  return me.role === "Admin" || me.role === "Reviewer";
}
export function canPlan(me: Member, i: Item) {
  if (i.schedule_status === "Scheduled") return false;
  return (
    i.kind === "Post" &&
    i.state !== "Shared" &&
    (manager(me) ||
      (me.role === "Creator" &&
        i.author === me.id &&
        (!i.assignee || i.assignee === me.id)))
  );
}
