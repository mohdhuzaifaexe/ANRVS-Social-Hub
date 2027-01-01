import type { Desk, Item } from "./desk";

export function eligible(member: Desk["members"][number], item: Item) {
  return member.active && member.id !== item.author && ["Admin", "Reviewer"].includes(member.role);
}
export function assigned(desk: Desk, item: Item) {
  return desk.members.find(m => m.id === item.reviewer_id && eligible(m, item));
}
export function reviewerLabel(desk: Desk, item: Item) {
  if (!item.reviewer_id) return "Unassigned";
  return assigned(desk, item)?.name ?? "Needs reassignment";
}
export const scopes = ["All reviews", "My reviews", "Unassigned", "Needs reassignment"];
export function inScope(desk: Desk, item: Item, scope: string) {
  if (scope === "My reviews") return assigned(desk, item)?.id === desk.me.id;
  if (scope === "Unassigned") return !item.reviewer_id;
  if (scope === "Needs reassignment") return !!item.reviewer_id && !assigned(desk, item);
  return true;
}
export function replaceReplyText(current: string, next: string, confirmChange: () => boolean) {
  return current === next || (current.trim() && !confirmChange()) ? current : next;
}
