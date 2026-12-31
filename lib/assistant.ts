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

// Use fixed wording for public suggestions. Never interpolate untrusted claims,
// numbers, destinations or contact details from a comment into a reply.
const facilityReplies: Record<string, string> = {
  DrinkingWater:
    "पेयजल की दिक्कत किस प्लेटफॉर्म पर है? पानी उपलब्ध नहीं है या आरओ मशीन खराब है?",
  CoachGuidance:
    "कोच इंडिकेटर की समस्या समझने के लिए ट्रेन नंबर, प्लेटफॉर्म और यात्रा का समय बताएं। टिकट या पीएनआर साझा न करें।",
  CleanStations:
    "सफाई या शौचालय की दिक्कत किस प्लेटफॉर्म पर और किस समय हुई? पास का कोई पहचान चिह्न बता सकें तो मदद मिलेगी।",
  AccessibleRailways:
    "कृपया बताएं कि किस प्लेटफॉर्म पर आने-जाने में दिक्कत हुई और किस सुविधा में सुधार चाहिए।",
  PassengerAmenities:
    "बैठने या छाया की सुविधा किस प्लेटफॉर्म के किस हिस्से में सबसे अधिक ज़रूरी है?",
  RailTickets:
    "टिकट लेने में परेशानी काउंटर पर हुई या मशीन पर? कृपया समय बताएं और बुकिंग की निजी जानकारी साझा न करें।",
};

export function analyzeComment(input: string, caption = "") {
  const c = input.trim().normalize("NFC").replace(/\s+/gu, " ");
  const sensitive =
    /(?:[0-9०-९][\s.()-]*){10}|[\w.+-]{1,128}@[\w.-]+\.\w+|\bpnr\b|पीएनआर/iu.test(
      c,
    );
  if (sensitive)
    return {
      sensitive,
      tone: "Neutral",
      intent: "Privacy",
      question: false,
      evidence: false,
      multiple: false,
      reply:
        "कृपया सार्वजनिक टिप्पणी से अपना फोन नंबर, पीएनआर या अन्य निजी जानकारी हटा दें। समस्या का संक्षिप्त विवरण ही साझा करें।",
    };

  // Only standalone affirmations. A qualification, question or denial must
  // still go through the complaint, evidence and question checks below.
  if (/^(?:(?:हा[ँं]?|ha{1,3}n?|yes|जी|ji)[,\s।]+)?(?:(?:बिल्कुल|बिलकुल|bilku+l|bilkool)(?:\s+(?:सही|sahi))?|सहमत हूँ|सहमत हूं)(?:\s+(?:जी|ji|है|hai))?[\s.।!🙏👍\uFE0F]*$/iu.test(c)) {
    const heading = caption.trim().slice(0, 240).split(/[।.!?？\n]/u)[0];
    const restoration = /यात्री (?:ट्रेन|रेल|गाड़ी)(?: सेवा)? (?:की )?बहाल(?:ी की (?:मांग|माँग)| की जा[एय])/u.test(heading) &&
      !/नहीं|विरोध|न करे|न की जा|अफवाह|झूठ/u.test(heading);
    return {
      sensitive, tone: "Supportive", intent: "Agreement",
      question: false, multiple: false, evidence: false, restoration,
      reply: restoration
        ? "यात्री ट्रेन सेवा की बहाली की मांग का समर्थन करने के लिए धन्यवाद। 🙏"
        : "हमारी बात से सहमति जताने के लिए आपका धन्यवाद। 🙏",
    };
  }

  // Match the whole compliment so "Sundar Nagar" and "सुंदर नहीं है" stay distinct.
  const praise =
    /^[\s👏🙏👍❤\uFE0F]*(?:(?:अति|बहुत|बेहद|ati|bahut|bahot|bohot) ?)?(?:सुंदर|सुन्दर|sundar|sunder)(?: (?:है|hai))?[\s!।.👏🙏👍❤\uFE0F]*$/iu.test(c);
  if (praise)
    return {
      sensitive,
      tone: "Supportive",
      intent: "Support",
      question: false,
      evidence: false,
      multiple: false,
      reply: "आपके उत्साहवर्धक शब्दों के लिए बहुत धन्यवाद।",
    };

  const doubt =
    /झूठ|फ़?र्ज़?ी|अफ़?वाह|भ्रामक|गलत खबर|गलत जानकारी|सब धोखा|सब दिखावा|सब नाटक|\b(?:jh?oo?th|jh?uth?|jhooth|farzi|fake|rumou?rs?|lies?|misleading|galat (?:khabar|jaankari))\b/iu.test(
      c,
    ) &&
    !/(?:झूठ|फ़?र्ज़?ी|अफ़?वाह)\s*नहीं|\bnot (?:a )?fake\b|\b(?:fake|jhooth|farzi) nahi\b/iu.test(
      c,
    );
  const proof =
    /सबूत|प्रमाण|स्रोत|सोर्स|आदेश दिखा|\b(?:proof|source|evidence|sab[uo]+t)\b/iu.test(
      c,
    );
  const support =
    !/समर्थन नहीं|नहीं करते|do not support|don.t support|support nahi/iu.test(c) &&
    /धन्यवाद|शुक्रिया|समर्थन|बहुत अच्छा|बधाई|बढ़िया|👍|\b(?:thanks?|support|shukriya|dhanyavad|dhanyawad|badhiya|bahut achha)\b/iu.test(
      c,
    );
  const coachDisplay = /कोच (?:डिस्प्ले|डिसप्ले|गाइडेंस|इंडिकेटर)|\bcoach (?:display|position|guidance|indicator)\b/iu.test(c);
  const lift = /लिफ्ट|लिफ़्ट|\blift\b/iu.test(c);
  const toilet = /शौचालय|टॉयलेट|\b(?:toilet|washroom|shauchalay)\b/iu.test(c);
  const light = /रोशनी|लाइट|प्रकाश व्यवस्था|अंधेरा|\b(?:light(?:ing|s)?|andhera|roshni)\b/iu.test(c);
  const atvm = /एटीवीएम|\batvm\b/iu.test(c);
  const issueText = c.replace(/(?:खराब|बंद|अंधेरा) नहीं|\b(?:kharab|band|andhera) (?:nahi|nhi|nahin)\b/giu," ");
  const facilityIssue = (lift || toilet || light || atvm || coachDisplay || /पानी|पेयजल|\b(?:water|paani|pani)\b/iu.test(c)) &&
    /(?:काम|चल|लग|मिल|आ)\S*\s+(?:ही )?नहीं|नहीं (?:लग|आ)|ताला लगा|अंधेरा|\b(?:ka+m|kam|chal|lag[ai]?|mil|aa?|chalu|available) (?:hi )?(?:nhi|nahi|nahin)|\b(?:nhi|nahi|nahin) (?:hai|h|ka+m|chal|lag|mil|aa?|kr|kar)|\b(?:out of order|closed|andhera|band h|gandi|gandgi)\b/iu.test(issueText);
  const missingFacility =
    /(?:पानी|शौचालय|लिफ्ट|बेंच|इंडिकेटर|सफाई|कोच|पेयजल|शेड|सुविधा|लाइट|रोशनी|light|water|paani|pani|lift|toilet|bench|indicator|safai|shed|suvidha)\s+(?:भी |bhi )?(?:नहीं|nahi|nhi|nahin)(?![\p{L}\p{M}])/iu.test(
      c,
    );
  const complaint =
    missingFacility ||
    facilityIssue ||
    (/खराब|समस्या|दिक्कत|शिकायत|बंद|नहीं (?:चल|मिल|काम)|काम नहीं|बेकार|बकवास|परेशान|गंद|चालू नहीं|दुर्भाग्य|समर्थन नहीं|कोई फायदा नहीं|\b(?:problems?|complaints?|broken|bad service|not working|dikkat|kharab|bekar|bakwaas|bakwas|ganda|band hai|kaam nahi|nahi (?:chal|mil|kar)|no water|no use)\b/iu.test(
      issueText,
    ) &&
      !/^(?:कोई )?(?:समस्या|शिकायत|दिक्कत) नहीं(?: है)?[।.!]*$/u.test(c));
  const timing =
    /(?:^|[^\p{L}\p{M}])कब(?:से|तक)?(?![\p{L}\p{M}])|तारीख|तिथि|किस दिन|\b(?:kab|kabse|kabtak|kb|kbtak|when|date|tarikh|tareekh)\b/iu.test(
      c,
    );
  const approval =
    /मंज़?ू|सर्वे|घोषणा|स्वीकृ|शुरू|बहाली|चलेगी|\b(?:approved?|approval|start|survey|shuru|chalegi|manjur|manzoor|manzuri|confirm|sanctioned)\b/iu.test(
      c,
    );
  const asks =
    /[?？]|क्यों|कैसे|कहाँ|कहां|क्या|कितन|किस (?:लिए|दिन|रूट|स्टेशन)|कौन|\b(?:kaise|kya|kyu|kyun|kyon|kaha|kahan|kaun|kitna|why|where|how|which|will|is it)\b/iu.test(
      c,
    );
  const claim =
    /मंज़?ूरी मिल|मंज़?ूर हो|स्वीकृत हो|हरी झंडी मिल|सर्वे पूरा|उद्घाटन हो|कल से|तय हो गई|पक्का चलेगी|\b(?:approved|confirmed|sanctioned|manzuri mil|kal se|will start|survey complete)\b/iu.test(
      c,
    );
  const question = asks || timing || (approval && !claim && !complaint);
  const evidence = doubt || proof || claim;
  const stop =
    /ठहराव|स्टॉपेज|रुकेगी|\b(?:stoppage|halt|rukegi|th[ae](?:ha?)?raa?[wvo])\b/iu.test(c);
  // Mentioning a past survey is different from asking for an approval date.
  // Keep route wording fixed and ask for evidence instead of confirming the claim.
  const pastSurvey = /सर्वे(?:क्षण)? (?:हो चुका|हुआ|हुवा|किया गया)|\bsurvey (?:hua|huwa|ho chuka|kiya gaya|was done)\b/iu.test(c);
  const denied = /नहीं|नही|विरोध|मत करो|ज़रूरी नहीं|\b(?:na|nahi|nahin|nhi|not|against|never|no)\b/iu.test(c);
  if (pastSurvey && !denied && !timing && !asks && !doubt && !proof && !complaint && !claim) {
    const route =
      /अकबर ?पुर|\bakbar ?pur\b/iu.test(c) &&
      /बसखारी|बासखारी|\bbaskh?ari\b/iu.test(c) &&
      /आजमगढ|आज़मगढ|\bazamgarh\b/iu.test(c);
    return {
      tone: "Neutral", intent: "Survey report", question: false, evidence: true,
      sensitive, multiple: false,
      reply: (route ? "अकबरपुर–बसखारी–आजमगढ़ मार्ग के " : "") +
        "सर्वे का ज़िक्र करने के लिए धन्यवाद। क्या आप सर्वे का वर्ष या रेलवे के किसी पत्र का संदर्भ साझा कर सकते हैं? इससे जानकारी की पुष्टि करने में मदद मिलेगी।",
    };
  }
  const trainNeed =
    /ट्रेन|यात्री गाड़ी|रेल सेवा|\b(?:trains?|tren|rail service)\b/iu.test(c) &&
    /ज़रूरी|जरूरी|जरुरी|ज़रूरत|जरूरत|आवश्यक|\b(?:[jz]a?r(?:u+|oo)r(?:i|ee|at)|needed|necessary)\b/iu.test(c);
  if (trainNeed && !denied && !stop && !question && !evidence && !complaint &&
      !/पानी|टिकट|कोच|सफाई|लिफ्ट|शौचालय|\b(?:water|ticket|coach|lift|toilet|pani|paani)\b/iu.test(c)) {
    return {
      tone: "Supportive", intent: "Train service support", sensitive,
      question: false, evidence: false, multiple: false,
      reply: "यात्री ट्रेन की मांग का समर्थन करने के लिए धन्यवाद। 🙏 आपके लिए किस रूट पर और किस समय ट्रेन सबसे उपयोगी होगी?",
    };
  }
  // Keep requests distinct from announcements, denials and questions about dates.
  const wantsStop =
    stop && !evidence && !question && !approval && !complaint &&
    /चाहिए|चाहिये|मांग|माँग|कृपया|\b(?:chahiye|chahie|chahiyeh|chaiye|maang|please|request)\b/iu.test(c) &&
    !/नहीं|मत करो|विरोध|\b(?:nahi|nahin|nhi|not|against|avoid)\b/iu.test(c);
  if (wantsStop) {
    const doubleLine =
      /दोहरीकरण|दूसरी (?:रेल )?लाइन|डबल लाइन|\b(?:2|do|double|second)\s*(?:railway |rail )?lines?\b/iu.test(c);
    const mariahu = /मड़?ियाह[ूु][ँं]?|\b(?:mariahu|mariyahu|mariahun|mariyahun)\b/iu.test(c);
    const place = mariahu ? "मड़ियाहूँ स्टेशन पर " : "";
    const extra = doubleLine ? " और दूसरी रेल लाइन" : "";
    const detail = /[0-9०-९]{5}/u.test(c)
      ? " इस ठहराव से किन यात्रियों को सबसे अधिक सुविधा मिलेगी?"
      : " कृपया उन ट्रेनों के नाम या नंबर बताएं जिनका ठहराव आप चाहते हैं।";
    return {
      tone: "Neutral",
      intent: "Stoppage request",
      reply: place + "ट्रेनों के ठहराव" + extra + " की मांग उठाने के लिए धन्यवाद।" + detail,
      sensitive,
      question,
      evidence,
      multiple: doubleLine,
    };
  }
  const tone = doubt
    ? "Negative"
    : complaint
      ? support
        ? "Mixed"
        : "Concerned"
      : support
        ? "Supportive"
        : "Neutral";
  const intent = doubt
    ? "Skepticism"
    : question && complaint
      ? "Question + Complaint"
      : proof
        ? "Source request"
        : claim && !question
          ? "Claim to verify"
          : (timing || approval) && question
            ? "Date or approval"
            : complaint
              ? "Complaint"
              : question
                ? "Question"
                : support
                  ? "Support"
                  : "Feedback";

  const chord =
    /(?:कॉ|को)र्ड|कार्ड लाइन|\b(?:chord|cord|card|kord) line\b/iu.test(c);
  const basti = /बस्ती|\bbasti\b/iu.test(c);
  const gorakhpur = /गोरखपुर|\bgorakhpur\b/iu.test(c);
  const delhi = /दिल्ली|\b(?:delhi|dilli)\b/iu.test(c);
  const tanda = /टांडा|टाण्डा|टाँडा|\btanda\b/iu.test(c);
  const akbarpur = /अकबरपुर|\bakbarpur\b/iu.test(c);
  const extension =
    basti && (tanda || gorakhpur || chord || /लाइन|रेल संपर्क|\bline\b/iu.test(c));
  const direct =
    /सीधे|सीधी|सीधा|गाड़ि|गाड़ी|यात्री सेवा|ट्रेन|मेमू|\b(?:direct|seedhi|sidhi|train|memu|passenger)\b/iu.test(
      c,
    );
  const facilities = topics
    .filter(([re, t]) => re.test(c) && Object.hasOwn(facilityReplies, t[2]))
    .map(([, t]) => t[2]);
  if (toilet && !facilities.includes("CleanStations")) facilities.push("CleanStations");
  if (light) facilities.push("Lighting");
  if (atvm && !facilities.includes("RailTickets")) facilities.push("RailTickets");
  if (lift && !facilities.includes("AccessibleRailways")) facilities.push("AccessibleRailways");
  const lines: string[] = [];
  if (doubt || proof) {
    lines.push(
      doubt
        ? "आपको किस जानकारी पर संदेह है? कृपया वह बिंदु बताएं ताकि मूल दस्तावेज़ से उसकी जाँच की जा सके।"
        : "कृपया बताएं कि किस दावे का स्रोत चाहिए। आदेश की तारीख और संदर्भ संख्या से उसकी पुष्टि की जा सकती है।",
    );
  }
  if (chord && (question || complaint || claim || doubt)) {
    lines.push(
      "कॉर्ड लाइन का सर्वे पूरा होने से अपने आप निर्माण की मंज़ूरी या यात्री ट्रेन चलाने का फैसला नहीं हो जाता।",
    );
    if (delhi || direct)
      lines.push(
        (tanda ? "टांडा से " : "") +
          (delhi ? "दिल्ली तक " : "") +
          "सीधी ट्रेन चलेगी या नहीं, इसकी पुष्टि रेलवे की आधिकारिक सूचना से ही होगी।",
      );
  }
  if (extension && (question || complaint || claim || chord))
    lines.push(
      (tanda ? "टांडा से बस्ती" : "बस्ती") +
        (gorakhpur ? " और आगे गोरखपुर" : "") +
        " तक रेल संपर्क की मांग अलग है। इस पर भी रेलवे से स्पष्ट जानकारी मिलनी चाहिए।",
    );
  if (stop && (question || complaint || claim)) {
    lines.push(
      "ठहराव की पुष्टि रेलवे की आधिकारिक समय-सारिणी या आदेश से होगी।" +
        (/[0-9०-९]{5}/u.test(c) ? "" : " कृपया ट्रेन का नाम या नंबर बताएं।"),
    );
  }
  if (
    !chord &&
    !stop &&
    !extension &&
    direct &&
    (timing || approval || delhi)
  ) {
    const service =
      tanda && akbarpur
        ? "टांडा–अकबरपुर यात्री सेवा"
        : delhi
          ? tanda
            ? "टांडा से दिल्ली के लिए सीधी ट्रेन"
            : "दिल्ली के लिए सीधी ट्रेन"
          : tanda
            ? "टांडा से यात्री सेवा"
            : "यात्री ट्रेन";
    lines.push(
      service +
        " के शुरू होने की तारीख और समय की पुष्टि रेलवे की आधिकारिक सूचना से ही होगी। संबंधित आदेश का लिंक हो तो कृपया साझा करें।",
    );
  }
  if (facilities.length && timing && !complaint && !lines.length) {
    const labels: Record<string, string> = {
      Lighting: "रोशनी",
      DrinkingWater: "पेयजल",
      CoachGuidance: "कोच इंडिकेटर",
      CleanStations: "सफाई और शौचालय",
      AccessibleRailways: "प्लेटफॉर्म तक पहुँच",
      PassengerAmenities: "बैठने और छाया",
      RailTickets: "टिकट",
    };
    lines.push(
      facilities.map((k) => labels[k]).join(" और ") +
        " को लेकर आपका सवाल समझ में आया। कृपया स्टेशन और प्लेटफॉर्म बताएं। काम पूरा होने की तारीख के लिए रेलवे की आधिकारिक सूचना ज़रूरी है।",
    );
  } else if ((complaint || question) && !doubt && !proof) {
    const details:Record<string,string>={
      Lighting:"स्टेशन के किस हिस्से में रोशनी कम है? कृपया प्लेटफॉर्म नंबर या पास का कोई पहचान चिह्न और समय बताएं।",
    };
    if (lift) details.AccessibleRailways="किस प्लेटफॉर्म की लिफ्ट में दिक्कत हुई और कब? क्या वहाँ रैंप या दूसरा सुलभ रास्ता उपलब्ध था?";
    if (atvm) details.RailTickets="किस स्टेशन की एटीवीएम पर दिक्कत हुई? कृपया समय और मशीन पर दिखी समस्या बताएं। भुगतान या टिकट की निजी जानकारी साझा न करें।";
    if (toilet) details.CleanStations="किस प्लेटफॉर्म के शौचालय में दिक्कत हुई? कृपया समय और समस्या बताएं, ताकि स्थान की सही पहचान हो सके।";
    if (coachDisplay) details.CoachGuidance="कोच इंडिकेटर पर जानकारी नहीं दिखी या गलत दिखी? कृपया ट्रेन नंबर और प्लेटफॉर्म बताएं। टिकट की निजी जानकारी साझा न करें।";
    for (const key of facilities.slice(0, 2)) lines.push(details[key]??facilityReplies[key]);
  }
  if (!lines.length && (timing || approval || claim))
    lines.push(
      "इसकी पुष्टि के लिए रेलवे का आधिकारिक आदेश ज़रूरी है। कृपया उपलब्ध सूचना का लिंक या पत्र संख्या साझा करें।",
    );
  if (!lines.length && complaint)
    lines.push(
      "आपकी परेशानी समझते हैं। कृपया स्टेशन, संबंधित सुविधा और समय बताएं। निजी जानकारी साझा न करें।",
    );
  if (!lines.length && question)
    lines.push(
      "सवाल के लिए धन्यवाद। कृपया संबंधित स्टेशन या मार्ग और अपनी प्राथमिकता बताएं ताकि हम आपकी बात सही समझ सकें।",
    );
  if (!lines.length)
    lines.push(
      support
        ? "आपके समर्थन के लिए धन्यवाद। यात्रियों के सुझाव हमारी मांगों को स्पष्ट बनाने में मदद करते हैं।"
        : "अपनी बात साझा करने के लिए धन्यवाद। आपके अनुसार सबसे पहले क्या सुधार होना चाहिए?",
    );
  const multiple =
    question &&
    (facilities.length > 1 ||
      (chord && extension) ||
      (c.match(/[?？]+/gu)?.length ?? 0) > 1 ||
      (c.match(/क्या|\bkya\b/giu)?.length ?? 0) > 1 ||
      (c.match(
        /क्यों|(?<![\p{L}\p{M}])कब(?![\p{L}\p{M}])|\b(?:kyun|why|kab)\b/giu,
      )?.length ?? 0) > 1);
  return {
    tone,
    intent,
    reply: lines.join(" "),
    sensitive,
    question,
    evidence,
    multiple,
  };
}
