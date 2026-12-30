import type { performance } from "./analytics";
import type { Draft, Item, Station } from "./desk";

type Row = ReturnType<typeof performance>["rows"][number];
const dayMs = 86400000;
const local = (iso: string) => new Date(Date.parse(iso) + 330 * 60000);
const shift = (day: string, n: number) =>
  new Date(Date.parse(day) + n * dayMs).toISOString().slice(0, 10);
const week = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
const slots = ["00:00–05:59", "06:00–11:59", "12:00–17:59", "18:00–23:59"];
const normalize = (value: string) =>
  value
    .normalize("NFC")
    .toLowerCase()
    .replace(/https?:\/\/\S+|#[\p{L}\p{M}\p{N}_]+/gu, " ")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();
const chord = "Tanda–Katehari chord line",
  basti = "Tanda–Basti rail link";

export function theme(row: Pick<Row, "text" | "topic">) {
  const t = " " + normalize(row.text) + " ";
  const tanda = / (?:टांडा|टाण्डा|टाँडा|टाडा|taanda|tanda) /u.test(t);
  const katehari = / (?:कटेहरी|कटेहड़ी|कटहरी|katehari|katehri) /u.test(t);
  if (tanda && katehari && row.topic === "Chord line") return chord;
  if (
    tanda &&
    /(?:टांडा|टाण्डा|टाँडा|टाडा|taanda|tanda) (?:से |to )?(?:बस्ती|basti) | (?:बस्ती|basti) (?:से |to )?(?:टांडा|टाण्डा|टाडा|tanda) /u.test(
      t,
    ) &&
    /रेल|लाइन|rail|line/u.test(t)
  )
    return basti;
  return row.topic;
}

const questions: Record<string, string> = {
  [chord]:
    "टांडा–कटेहरी कॉर्ड रेल लाइन के प्रस्ताव को लेकर आपका सबसे अहम सवाल क्या है? यात्री सेवाओं पर किस पहलू की जानकारी पहले माँगी जाए?",
  [basti]:
    "टांडा–बस्ती रेल संपर्क की माँग पर आपकी क्या राय है? इस मार्ग पर आप अभी कैसे यात्रा करते हैं और कितना समय लगता है?",
  "Chord line":
    "कॉर्ड लाइन की माँग पर यात्रियों की कौन सी ज़रूरत सबसे पहले रखी जाए? अपना मार्ग और सुझाव बताइए।",
  "New lines":
    "आप किन दो शहरों के बीच सीधे रेल संपर्क की ज़रूरत महसूस करते हैं? अभी इस यात्रा में क्या परेशानी होती है?",
  "Passenger services":
    "यात्री ट्रेन के लिए कौन सा गंतव्य और कौन सा समय आपके रोज़ के सफर में सबसे उपयोगी होगा?",
  "Train stops":
    "किस ट्रेन के ठहराव की सबसे ज़्यादा ज़रूरत है? ट्रेन का नाम या नंबर और यात्रा की दिशा बताइए।",
  "Station facilities":
    "प्लेटफॉर्म पर यात्रियों के लिए सबसे ज़रूरी सुधार क्या है? जगह और अपना हाल का अनुभव साझा करें।",
  Access: "स्टेशन तक पहुँचने में सबसे बड़ी दिक्कत कहाँ आती है? किस रास्ते पर सुधार चाहिए?",
  "Waiting areas":
    "ट्रेन का इंतज़ार करते समय बैठने और छाया की सुविधा कैसी है? अपने प्लेटफॉर्म का नंबर भी बताइए।",
  Ticketing: "टिकट लेते समय आपके अनुभव में किस सुविधा को बेहतर बनाने की ज़रूरत है?",
  Information:
    "ट्रेन का समय और प्लेटफॉर्म पता करने में आपको कौन सी जानकारी सबसे उपयोगी लगती है?",
  Water: "पेयजल की सुविधा कहाँ आसानी से मिलती है और कहाँ सुधार की ज़रूरत है?",
  Accessibility:
    "बुज़ुर्गों और दिव्यांग यात्रियों के लिए स्टेशन पर आवागमन कैसे आसान बनाया जा सकता है?",
};
const localFocus: Record<string, string> = {
  Tanda: "Passenger services",
  "Akbarpur Junction": "Station facilities",
  Malipur: "Water",
  Jafarganj: "Train stops",
  Katehari: "Access",
  Surapur: "Passenger services",
};
const fallback = [
  "Station facilities",
  "Passenger services",
  "Train stops",
  "Access",
  "Waiting areas",
  "Ticketing",
  "Information",
  "Water",
  "Accessibility",
];
function groups(rows: Row[], label: (r: Row) => string) {
  const buckets = new Map<string, Row[]>();
  for (const row of rows) {
    const key = label(row);
    const bucket = buckets.get(key) ?? [];
    bucket.push(row);
    buckets.set(key, bucket);
  }
  return [...buckets]
    .map(([name, list]) => {
      const numbers = list.map((r) => r.engagement!).sort((a, b) => a - b);
      const n = numbers.length;
      return {
        name,
        count: n,
        median:
          (numbers[Math.floor((n - 1) / 2)] + numbers[Math.floor(n / 2)]) / 2,
      };
    })
    .sort(
      (a, b) =>
        Number(b.count >= 3) - Number(a.count >= 3) ||
        b.median - a.median ||
        b.count - a.count ||
        a.name.localeCompare(b.name),
    );
}
export function strategy(
  rows: Row[],
  stations: Station[],
  items: Item[],
  asOf: string,
  today: string,
) {
  const start = shift(today, -27);
  const through = shift(today, 7);
  const last = local(asOf).toISOString().slice(0, 10);
  const fb = items.filter(
    (i) => i.platform === "Facebook" && i.kind === "Post",
  );
  const plans = fb.filter(
    (i) =>
      i.state !== "Shared" &&
      i.due &&
      i.due.slice(0, 10) > today &&
      i.due.slice(0, 10) <= through,
  );
  const eligible = rows
    .filter(
      (r) =>
        !r.partial &&
        r.engagement != null &&
        Date.parse(asOf) - Date.parse(r.published) >= dayMs,
    )
    .sort(
      (a, b) =>
        b.engagement! - a.engagement! || b.published.localeCompare(a.published),
    );
  const topics = groups(eligible, theme);
  const weekdays = groups(
    eligible,
    (r) => week[local(r.published).getUTCDay()],
  );
  const times = groups(
    eligible,
    (r) => slots[Math.floor(local(r.published).getUTCHours() / 6)],
  );
  const coverage = stations
    .map((station) => {
      const key = station.station;
      const mentions = rows
        .filter((r) => r.keys.includes(key))
        .sort((a, b) => b.day.localeCompare(a.day));
      const planned = plans.filter((i) => i.station === key).length;
      const pending = fb.filter(
        (i) => i.station === key && i.state !== "Shared" && !plans.includes(i),
      ).length;
      return {
        station,
        planned,
        pending,
        count: mentions.filter((r) => r.day >= start).length,
        last: mentions[0]?.day ?? "",
        best: eligible.find((r) => r.keys.includes(key)),
      };
    })
    .sort(
      (a, b) =>
        a.planned - b.planned ||
        a.pending - b.pending ||
        a.count - b.count ||
        a.last.localeCompare(b.last) ||
        a.station.name.localeCompare(b.station.name),
    );
  const used = new Set([
    ...fb.map((i) => normalize(i.body)),
    ...rows.map((r) => normalize(r.text)),
  ]);
  const picks = new Map<string, number>();
  const chosen = new Set<string>();
  const weekPlan = Array.from({ length: 7 }, (_, index) => {
    const day = shift(today, index + 1);
    const booked = plans.filter((i) => i.due!.startsWith(day + "T"));
    if (booked.length) return { day, booked };
    const count = (key: string) => picks.get(key) ?? 0;
    const order = coverage
      .slice()
      .sort((a, b) => count(a.station.station) - count(b.station.station));
    for (const candidate of order) {
      const { station, best } = candidate;
      const key = station.station;
      const lead = best ? theme(best) : "";
      const options = [lead, localFocus[key], ...fallback].filter(
        (x): x is string => !!x && Object.hasOwn(questions, x),
      );
      options.sort((a, b) => Number(chosen.has(a)) - Number(chosen.has(b)));
      for (const idea of options) {
        const body = station.hindi + " के यात्रियों से सवाल\n\n" + questions[idea];
        if (used.has(normalize(body))) continue;
        const draft: Draft = {
          station: key,
          platform: "Facebook",
          kind: "Post",
          category: "Question",
          body,
          title: (station.name + " · " + idea).slice(0, 140),
          source: "",
          incoming: "",
        };
        picks.set(key, count(key) + 1);
        used.add(normalize(body));
        chosen.add(idea);
        return {
          day,
          booked,
          draft,
          candidate,
          idea,
          example: lead === idea ? best : undefined,
        };
      }
    }
    return { day, booked };
  });
  const examples = eligible
    .filter(
      (r, i, list) =>
        theme(r) !== "Other" &&
        list.findIndex((p) => theme(p) === theme(r)) === i,
    )
    .slice(0, 3);
  return {
    weekPlan,
    coverage,
    topics,
    weekdays,
    times,
    examples,
    eligible: eligible.length,
    stale: last !== today,
    start,
    last,
    through,
  };
}
export type Strategy = ReturnType<typeof strategy>;

export function followUp(topic: string) {
  return Object.hasOwn(questions, topic)
    ? questions[topic]
    : "इस विषय पर आपका सबसे अहम सवाल क्या है?";
}
