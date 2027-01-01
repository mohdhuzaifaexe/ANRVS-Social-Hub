import type { Desk, Entry } from "./desk";

export type SourceRef = { topic: string; revision: number };
export type SourceDecision = SourceRef & { item: number; actor: number; correction: number | null };

export function surveyOnly() {
  return "इस दस्तावेज़ में सर्वे का उल्लेख है। इससे निर्माण की मंज़ूरी या यात्री सेवा शुरू होने की तारीख की पुष्टि नहीं होती। यदि आपके पास रेलवे की नई सूचना है तो कृपया उसका सार्वजनिक लिंक साझा करें।";
}
export function correctionBody(claim: string) {
  return "स्पष्टीकरण • " + (claim === "Survey" ? surveyOnly() :
    "कृपया इस विषय की नई जानकारी के लिए रेलवे की सार्वजनिक सूचना देखें। किसी प्रस्ताव से सेवा शुरू होने की तारीख की पुष्टि नहीं होती।");
}

// One current task per published item. An unchanged refresh or a repeated decision
// cannot create another task. A later revision always needs its own independent review.
export function sourceQueue(desk: Pick<Desk, "items" | "log" | "sourceDecisions">) {
  const latest = new Map<string, Entry>();
  const versions = new Map<string, Entry>();
  for (const entry of desk.log) {
    versions.set(entry.topic + ":" + entry.revision, entry);
    if ((latest.get(entry.topic)?.revision ?? 0) < entry.revision) latest.set(entry.topic, entry);
  }
  const decided = new Set(desk.sourceDecisions?.map(d => [d.item, d.topic, d.revision].join(":")));
  return desk.items.flatMap(item => {
    const ref = item.sourceRef;
    if (!ref || item.state !== "Shared" || item.comment_blocked) return [];
    const before = versions.get(ref.topic + ":" + ref.revision);
    const current = latest.get(ref.topic);
    if (!before || !current || current.station !== item.station || before.station !== item.station ||
      current.revision <= ref.revision || current.tracker?.operation === "Archive" ||
      decided.has([item.id, ref.topic, current.revision].join(":"))) return [];
    return [{ item, before, current }];
  });
}
