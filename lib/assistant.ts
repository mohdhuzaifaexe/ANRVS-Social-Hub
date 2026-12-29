import type { Desk, Draft, Entry, Item, Station } from "./desk";

type Prompt = [title: string, question: string, tag: string];
const local = new Map<string, Prompt>([
  [
    "Tanda",
    [
      "Passenger service to Tanda",
      "अकबरपुर तक यात्री ट्रेन की बहाली की मांग पर आपकी क्या राय है? रोज़ आने-जाने के लिए कौन सा समय सबसे उपयोगी होगा?",
      "PassengerTrains",
    ],
  ],
  [
    "Akbarpur Junction",
    [
      "Finding the right coach",
      "ट्रेन आने पर अपना कोच ढूँढने में कितनी आसानी होती है? प्लेटफॉर्म और अपने हाल के अनुभव का ज़िक्र करें।",
      "CoachGuidance",
    ],
  ],
  [
    "Malipur",
    [
      "Drinking water access",
      "प्लेटफॉर्म पर पीने का पानी कहाँ आसानी से मिलता है? किस जगह अतिरिक्त सुविधा की ज़रूरत है?",
      "DrinkingWater",
    ],
  ],
  [
    "Katehari",
    [
      "Station access",
      "स्टेशन तक पहुँचने में किस रास्ते पर सबसे अधिक दिक्कत आती है? आप क्या सुधार चाहेंगे?",
      "StationAccess",
    ],
  ],
  [
    "Jafarganj",
    [
      "Waiting for a train",
      "ट्रेन का इंतज़ार करते समय बैठने और धूप से बचने की व्यवस्था कैसी लगी?",
      "PassengerAmenities",
    ],
  ],
  [
    "Surapur",
    [
      "Local travel needs",
      "यात्री ट्रेन की सुविधा मिले तो आप किस शहर तक जाना चाहेंगे और किस समय?",
      "RailConnectivity",
    ],
  ],
]);
const topics: [RegExp, Prompt][] = [
  [
    /पानी|जल की|water|pani|paani/i,
    [
      "Drinking water",
      "पीने के पानी की सुविधा के लिए सबसे ज़रूरी जगह कौन सी है?",
      "DrinkingWater",
    ],
  ],
  [
    /कोच|इंडिकेटर|coach|indicator/i,
    [
      "Coach guidance",
      "कोच की स्थिति का पता लगाने में क्या परेशानी आती है? प्लेटफॉर्म का नाम या नंबर बताएं।",
      "CoachGuidance",
    ],
  ],
  [
    /शौचालय|सफाई|साफ़|toilet|clean/i,
    [
      "Cleanliness",
      "सफाई और शौचालय की सुविधा में कहाँ सुधार की ज़रूरत है?",
      "CleanStations",
    ],
  ],
  [
    /लिफ्ट|पुल|सीढ़|lift|bridge|accessible/i,
    [
      "Step-free access",
      "बुज़ुर्गों और दिव्यांग यात्रियों के लिए प्लेटफॉर्म तक पहुँच कैसे आसान बनाई जा सकती है?",
      "AccessibleRailways",
    ],
  ],
  [
    /ठहराव|स्टॉपेज|stoppage|halt/i,
    [
      "Train stoppages",
      "किस ट्रेन के ठहराव की सबसे ज़्यादा ज़रूरत है और क्यों? ट्रेन का नाम या नंबर बताएं।",
      "TrainStoppage",
    ],
  ],
  [
    /बहाली|यात्री गाड़ी|यात्री ट्रेन|passenger|memu|मेमू/i,
    [
      "Passenger service",
      "यात्री ट्रेन की मांग को लेकर आपकी प्राथमिकता क्या है? मार्ग और सुविधाजनक समय बताएं।",
      "PassengerTrains",
    ],
  ],
  [
    /कॉर्ड|बस्ती|नई लाइन|chord|new line|basti/i,
    [
      "Rail connections",
      "रेल संपर्क बेहतर होने पर किन इलाकों के यात्रियों को सबसे अधिक लाभ होगा?",
      "RailConnectivity",
    ],
  ],
  [
    /छाया|शेड|बेंच|बैठने|shelter|bench/i,
    [
      "Seating and shade",
      "प्लेटफॉर्म पर बेंच या शेड सबसे पहले कहाँ लगना चाहिए?",
      "PassengerAmenities",
    ],
  ],
  [
    /टिकट|ticket|atvm/i,
    [
      "Tickets",
      "टिकट लेने में आपका अनुभव कैसा रहा? किस समय ज़्यादा सुविधा की ज़रूरत रहती है?",
      "RailTickets",
    ],
  ],
];
const general: Prompt[] = [
  [
    "Passenger priorities",
    "यात्रियों के लिए एक बदलाव चुनना हो तो आप किस सुविधा को प्राथमिकता देंगे? वजह भी बताएं।",
    "PassengerVoice",
  ],
  [
    "Access to the station",
    "स्टेशन आने-जाने के लिए आप कौन सा साधन लेते हैं? रास्ते में क्या सुधार चाहेंगे?",
    "StationAccess",
  ],
  [
    "Travel information",
    "यात्रा से पहले आपको कौन सी जानकारी आसानी से नहीं मिल पाती है?",
    "RailInformation",
  ],
  [
    "Questions for the railway",
    "रेलवे से अगली बार कौन सा सवाल पूछा जाए? अपना सुझाव एक वाक्य में लिखें।",
    "PassengerVoice",
  ],
];
export type PickIdea = {
  key: string;
  row: Station;
  record?: Entry;
  prompt: Prompt;
  reason: string;
  score: number;
  recent: number;
};

export function currentRecords(log: Entry[]) {
  const latest = new Map<string, Entry>();
  for (const e of log) {
    const key = JSON.stringify([e.station, e.topic]);
    if ((latest.get(key)?.revision ?? 0) < e.revision) latest.set(key, e);
  }
  return Array.from(latest.values()).filter(
    (e) => !["Resolved", "Completed", "Closed"].includes(e.status),
  );
}
function words(text: string) {
  return (
    text
      .normalize("NFC")
      .toLowerCase()
      .replace(/https?:\/\/\S+|#[\p{L}\p{M}\p{N}_]+/gu, " ")
      .match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
  );
}
export function similarPost(d: Draft, items: Item[], except?: number) {
  if (d.kind !== "Post") return;
  const tokens = words(d.body);
  if (!tokens.length) return;
  const a = new Set(tokens);
  let best = 0,
    match: Item | undefined;
  for (const i of items) {
    if (
      i.kind !== "Post" ||
      i.station !== d.station ||
      i.platform !== d.platform ||
      i.id === except
    )
      continue;
    const other = words(i.body);
    const b = new Set(other);
    const common = [...a].filter((w) => b.has(w)).length;
    const score =
      tokens.join(" ") === other.join(" ")
        ? 1
        : Math.min(a.size, b.size) >= 7
          ? (2 * common) / (a.size + b.size)
          : 0;
    if (score >= 0.82 && score > best) {
      match = i;
      best = score;
    }
    if (best === 1) break;
  }
  return match;
}
export function recommendations(desk: Desk, day: string, station: string) {
  const dayNumber = Math.floor(Date.parse(day) / 86400000);
  const picks: PickIdea[] = [];
  const records = currentRecords(desk.log);
  const toDay = (iso: string) =>
    Math.floor((Date.parse(iso) + 19800000) / 86400000);
  desk.directory.forEach((row, index) => {
    if (station && row.station !== station) return;
    const posts = desk.items.filter(
      (i) => i.station === row.station && i.kind === "Post",
    );
    const recent = posts.filter((i) => dayNumber - toDay(i.updated) < 7);
    const planned = posts.some(
      (i) => i.state !== "Shared" && i.due?.startsWith(day),
    );
    function add(
      key: string,
      prompt: Prompt,
      priority: number,
      record?: Entry,
    ) {
      const title = record?.title ?? prompt[0];
      const repeated = recent.some(
        (i) => i.title === title || i.body.includes(prompt[1]),
      );
      const score =
        priority -
        Math.min(recent.length, 5) * 7 -
        (planned ? 35 : 0) -
        (repeated ? 70 : 0);
      const reason = repeated
        ? "Similar topic this week"
        : planned
          ? "Already planned today"
          : record
            ? record.evidence !== "None"
              ? record.evidence + " on file"
              : "Open " + record.kind.toLowerCase()
            : recent.length
              ? "Another passenger question"
              : "No posts updated in 7 days";
      picks.push({
        row,
        record,
        prompt,
        score,
        recent: recent.length,
        reason,
        key: JSON.stringify([row.station, key]),
      });
    }
    for (const e of records.filter((e) => e.station === row.station)) {
      const prompt =
        topics.find(([re]) => re.test(e.title))?.[1] ??
        (e.kind === "Project" ? general[3] : general[0]);
      add("topic-" + e.topic, prompt, e.evidence === "None" ? 18 : 26, e);
    }
    const main = local.get(row.station);
    if (main) add("local", main, 12);
    general.forEach((_, j) => {
      const k = (dayNumber + index + j) % general.length;
      add("general" + k, general[k], 6 - j);
    });
  });
  const ranked = picks.sort((a, b) => b.score - a.score);
  if (station) return ranked;
  const seen = new Set<string>();
  return ranked.filter((p) => {
    if (seen.has(p.row.station)) return false;
    seen.add(p.row.station);
    return true;
  });
}
export function makeCaption(
  p: PickIdea,
  platform: string,
  hashtags: boolean,
): Draft {
  const { row, record, prompt } = p;
  const stationTag = row.name.replace(/[^\p{L}\p{M}\p{N}]/gu, "");
  const tags = [
    ...new Set(
      [stationTag, prompt[2], "AmbedkarNagar", "ANRVS"].filter(Boolean),
    ),
  ];
  const question = row.hindi + " • " + prompt[1];
  const body =
    platform === "Instagram"
      ? "📍 " + row.hindi + "\n\n" + prompt[1] + "\n\nकमेंट में अपनी राय बताएं।"
      : platform === "X"
        ? question
        : question +
          "\n\nकृपया अपना अनुभव साझा करें। फोन नंबर या टिकट की निजी जानकारी न लिखें।";
  return {
    kind: "Post",
    station: row.station,
    platform,
    title: record?.title ?? prompt[0],
    category: "Question",
    source: record?.source ?? "",
    incoming: "",
    body:
      body +
      (hashtags
        ? "\n\n" +
          (platform === "X" ? [stationTag || "AmbedkarNagar", "ANRVS"] : tags)
            .map((t) => "#" + t)
            .join(" ")
        : ""),
  };
}

// Recognize only unchanged assistant captions. Never replace custom writing.
export function adaptCaption(
  d: Draft,
  desk: Desk,
  day: string,
  platform: string,
) {
  if (d.kind !== "Post" || !d.body) return;
  for (const p of recommendations(desk, day, d.station)) {
    for (const tags of [true, false]) {
      const original = makeCaption(p, d.platform, tags);
      if (
        d.body === original.body &&
        d.title === original.title &&
        d.source === original.source
      )
        return makeCaption(p, platform, tags).body;
    }
  }
}
export function sourceHint(d: Draft) {
  const claim =
    /स्वीकृति मिल|कल से|बहाल हुई|लोकार्पण|मंज़?ूर|स्वीकृत|हरी झंडी|चलेगी|चलेगा|शुरू (?:हुई|होग|हो गई)|बहाल हो|सर्वे पूरा|काम पूरा|निर्माण पूरा|उद्घाटन|घोषणा|तय हो|approved|confirmed|sanctioned|will start|has started|inaugurat|manzoor|manjur|shuru ho/i.test(
      d.body,
    );
  if (d.category !== "Official update" && !claim) return "";
  if (!d.source.trim())
    return d.category === "Official update"
      ? "Add the official source link before submitting for review."
      : "Possible announcement without a source. Check the date and order, or phrase it as a request.";
  return "Check the linked document for the exact date, wording and scope. A survey or proposal does not establish final approval.";
}

export function analyzeComment(input: string) {
  const c = input.trim().normalize("NFC");
  const support =
    !/समर्थन नहीं|नहीं करते|do not support|don.t support/iu.test(c) &&
    /धन्यवाद|शुक्रिया|समर्थन|बहुत अच्छा|बधाई|thanks?|support|shukriya|dhanyavad|बढ़िया|👍/iu.test(
      c,
    );
  const complaint =
    /खराब|समस्या|दिक्कत|शिकायत|बंद|नहीं (?:है|चल|मिल|काम)|काम नहीं|बेकार|बकवास|परेशान|गंद|चालू नहीं|दुर्भाग्य|समर्थन नहीं|problem|complaint|broken|bad service|not working|dikkat|nahi|kharab|bekar|ganda|band hai/i.test(
      c,
    );
  const sensitive =
    /(?:[0-9०-९][\s.()-]*){10}|[\w.+-]+@[\w.-]+\.\w+|\bpnr\b|पीएनआर/iu.test(c);
  const check =
    /(?:^|[^\p{L}\p{M}])कब(?:से|तक)?(?![\p{L}\p{M}])|मंजू|मंज़ू|सर्वे|घोषणा|तारीख|तिथि|शुरू|स्वीकृत|बहाली|चलेगी|\b(?:kab|kabse|kabtak|when|date|approved|start|survey|shuru|chalegi|manjur|confirm)\b/iu.test(
      c,
    );
  const question =
    /[?？]|क्यों|कैसे|कहाँ|कहां|क्या|\b(?:kaise|kya|kyu|why|where|how)\b/iu.test(c);
  const topic = topics.find(([re]) => re.test(c))?.[1];
  const tone = complaint
    ? support
      ? "Mixed"
      : "Concerned"
    : support
      ? "Supportive"
      : "Neutral";
  const intent = sensitive
    ? "Privacy"
    : check
      ? "Date or approval"
      : complaint
        ? "Complaint"
        : question
          ? "Question"
          : support
            ? "Support"
            : "Feedback";
  const reply = sensitive
    ? "कृपया सार्वजनिक टिप्पणी से अपना फोन नंबर, पीएनआर या अन्य निजी जानकारी हटा दें। समस्या का संक्षिप्त विवरण ही साझा करें।"
    : check
      ? "आपका सवाल महत्वपूर्ण है। सेवा शुरू होने की तारीख या मंज़ूरी की पुष्टि के लिए रेलवे का आधिकारिक आदेश ज़रूरी है। संबंधित सार्वजनिक सूचना का लिंक हो तो कृपया साझा करें।"
      : complaint
        ? "आपकी परेशानी समझते हैं। कृपया स्टेशन, प्लेटफॉर्म और समय बताएं। " +
          (topic?.[2] === "CoachGuidance" ? "ट्रेन नंबर भी उपयोगी होगा। " : "") +
          "निजी जानकारी साझा न करें।"
        : question
          ? "सवाल के लिए धन्यवाद। " +
            (topic?.[2] === "TrainStoppage"
              ? "कृपया ट्रेन का नाम या नंबर और स्टेशन बताएं।"
              : "कृपया स्टेशन और संबंधित सुविधा या मार्ग का नाम बताएं ताकि सवाल सही ढंग से समझ सकें।")
          : support
            ? "आपके समर्थन के लिए धन्यवाद। यात्रियों के सुझाव हमारी मांगों को स्पष्ट बनाने में मदद करते हैं।"
            : "अपनी बात साझा करने के लिए धन्यवाद। आपके अनुसार सबसे पहले क्या सुधार होना चाहिए?";
  return { tone, intent, reply, sensitive };
}
