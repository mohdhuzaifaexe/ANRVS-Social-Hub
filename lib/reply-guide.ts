import type { Entry, FacebookPost, Item } from "./desk";
import type { analyzeComment } from "./assistant";

type Analysis = ReturnType<typeof analyzeComment>;
export const replyStyles = ["Short", "Detailed", "Professional"] as const;
type Trio = readonly [string, string, string];

const topics = [
  ["Chord line", /कॉर्ड|कोर्ड|कार्ड लाइन|\b(?:chord|cord|card) line\b/iu],
  [
    "Train stops",
    /ठहराव|स्टॉपेज|रुकेगी|\b(?:stoppage|halt|rukegi|th[ae](?:ha?)?raa?[wvo])\b/iu,
  ],
  ["Survey", /सर्वे|डीपीआर|\b(?:dpr|survey)\b/iu],
  [
    "Coach display",
    /कोच (?:इंडिकेटर|डिस्प्ले|गाइडेंस)|\bcoach (?:guidance|display|indicator)\b/iu,
  ],
  ["Escalator", /एस्केलेटर|एस्कलेटर|स्वचालित सीढ़ी|\bescalator/iu],
  ["Lift", /लिफ़?्ट|\blifts?\b/iu],
  ["Drinking water", /पेयजल|पानी|आरओ|\b(?:paani|pani|water|ro)\b/iu],
  ["Lighting", /लाइट|रोशनी|अंधेरा|\b(?:lights?|lighting|andhera|roshni)\b/iu],
  ["Toilet", /शौचालय|टॉयलेट|\b(?:toilet|washroom|shauchalay)\b/iu],
  ["Ticket machine", /एटीवीएम|\batvm\b/iu],
  [
    "Rail link",
    /रेल(?:वे)? लाइन|रेल संपर्क|रेलमार्ग|\b(?:rail(?:way)? link|rail(?:way)? line|connectivity)\b/iu,
  ],
  [
    "Passenger service",
    /ट्रेन|यात्री सेवा|मेमू|यात्री गाड़ी|\b(?:trains?|passenger|memu|tren)\b/iu,
  ],
] as const;
type Topic = (typeof topics)[number][0];
const labels: Record<Topic, string> = {
  "Chord line": "कॉर्ड लाइन",
  "Train stops": "ट्रेन के ठहराव",
  Survey: "रेल सर्वे",
  "Coach display": "कोच इंडिकेटर",
  Escalator: "एस्केलेटर",
  Lift: "लिफ्ट",
  "Drinking water": "पेयजल",
  Lighting: "रोशनी",
  Toilet: "शौचालय",
  "Ticket machine": "एटीवीएम",
  "Rail link": "रेल संपर्क",
  "Passenger service": "यात्री ट्रेन सेवा",
};
export function themes(text: string) {
  const s = text
    .normalize("NFC")
    .replace(/https?:\/\/\S+/giu, " ")
    .replace(/\s+/gu, " ");
  return topics.filter(([, re]) => re.test(s)).map(([name]) => name);
}

// Only the caption belonging to the linked Page and post can supply context.
export function parentCaption(
  key: string,
  page: string | null,
  posts: FacebookPost[],
) {
  const [owner, post, target, extra] = key.split(":");
  if (
    !page ||
    !/^\d+$/.test(page) ||
    owner !== page ||
    extra !== undefined ||
    !/^\d+(?:_\d+)?$/.test(target ?? "") ||
    !/^\d+(?:_\d+)?$/.test(post ?? "") ||
    (post.includes("_") && !post.startsWith(page + "_"))
  )
    return "";
  const rows = posts.filter((p) => p.id === post);
  return rows.length === 1 ? rows[0].text : "";
}

export function contextFor(
  comment: string,
  caption: string,
  analysis: Analysis,
) {
  const named = themes(comment);
  const parent = themes(caption);
  // Generic references like "kab hoga?" can borrow one topic only.
  const implicit =
    comment.trim().length <= 64 &&
    !named.length &&
    parent.length === 1 &&
    !analysis.sensitive &&
    !analysis.evidence &&
    !analysis.multiple &&
    (analysis.question || /update|अपडेट|कब|when|kab/iu.test(comment)) &&
    /^(?:ये|यह|इसका|इसकी|इस पर|इसमें|कब|कितना|कितनी|क्या अपडेट|अभी तक|ye|yeh|iska|kab|kb|when|any update|kya update)(?:\s|[?？.!।]|$)/iu.test(
      comment.trim(),
    );
  const topic = analysis.sensitive
    ? undefined
    : (named[0] ?? (implicit ? parent[0] : undefined));
  const mismatch =
    !!topic &&
    named.length > 0 &&
    parent.length > 0 &&
    !named.some((t) => parent.includes(t));
  const warn =
    analysis.evidence ||
    checkClaim(comment) ||
    analysis.intent === "Date or approval" ||
    /पुष्टि|मंज़?ूर|स्वीकृत|उद्घाटन|आदेश|सर्वे|घोषणा|\b(?:approved|confirmed|order|survey|sanctioned)\b/iu.test(
      comment,
    );
  return { topic, implicit, mismatch, warn, parent: parent.slice(0, 3), named };
}

const facility: Partial<Record<Topic, [string, string]>> = {
  "Coach display": ["कोच नंबर नहीं दिखा या गलत दिखा?", "ट्रेन नंबर और प्लेटफॉर्म"],
  Lift: ["लिफ्ट तक पहुँचने में दिक्कत हुई या लिफ्ट बंद थी?", "प्लेटफॉर्म और समय"],
  Escalator: ["आप एस्केलेटर की किस जगह की बात कर रहे हैं?", "प्लेटफॉर्म या प्रवेश द्वार"],
  "Drinking water": [
    "पानी उपलब्ध नहीं था या मशीन में खराबी थी?",
    "प्लेटफॉर्म और पानी के काउंटर की जगह",
  ],
  Lighting: ["किस हिस्से में रोशनी कम थी?", "जगह और समय"],
  Toilet: ["शौचालय बंद था या सफाई की समस्या थी?", "प्लेटफॉर्म और समय"],
  "Ticket machine": [
    "मशीन बंद थी या टिकट निकालने में दिक्कत हुई?",
    "स्टेशन और मशीन की जगह",
  ],
};

// Public wording comes only from fixed phrases or the existing local analyzer.
// Never interpolate a person's words, a record title, notes, links or status.
export function replyOptions(
  comment: string,
  caption: string,
  a: Analysis,
  alternate = false,
) {
  const ctx = contextFor(comment, caption, a);
  const { topic, implicit, warn } = ctx;
  const base = a.reply.replaceAll("टिकट या पीएनआर", "टिकट की निजी जानकारी");
  const pick = (one: Trio, two: Trio) => (alternate ? two : one);
  const text = comment.normalize("NFC");
  const subject = topic ? labels[topic] : "इस विषय";
  function render(): Trio {
    if (a.sensitive)
      return pick(
        [
          "कृपया अपनी निजी जानकारी सार्वजनिक टिप्पणी से हटा दें।",
          base,
          "गोपनीयता के लिए कृपया निजी विवरण हटा दें और केवल समस्या का उल्लेख करें।",
        ],
        [
          "कृपया यहाँ व्यक्तिगत विवरण साझा न करें।",
          "सार्वजनिक टिप्पणी से निजी विवरण हटा दें। समस्या कहाँ और कब हुई, इतना बताना पर्याप्त है।",
          "आपकी गोपनीयता महत्वपूर्ण है। कृपया संपर्क और बुकिंग संबंधी निजी विवरण हटाकर अपनी बात रखें।",
        ],
      );
    if (a.intent === "Survey report") {
      const route = base.startsWith("अकबरपुर–बसखारी–आजमगढ़")
        ? "अकबरपुर–बसखारी–आजमगढ़ मार्ग के "
        : "";
      return pick(
        [
          "कृपया " + route + "सर्वे का वर्ष या पत्र संख्या बताएं।",
          base,
          "कृपया " +
            route +
            "सर्वे से संबंधित रेलवे के पत्र का संदर्भ उपलब्ध कराएँ, ताकि उसके दायरे की पुष्टि की जा सके।",
        ],
        [
          "क्या आपके पास इस सर्वे का कोई आधिकारिक संदर्भ है?",
          "आपने " +
            route +
            "सर्वे का ज़िक्र किया है। किस वर्ष की बात है? रेलवे की रिपोर्ट या सार्वजनिक लिंक से मार्ग की जाँच में मदद मिलेगी।",
          "सर्वे और निर्माण की स्वीकृति अलग विषय हैं। कृपया संबंधित सर्वे रिपोर्ट की तारीख या संदर्भ संख्या साझा करें।",
        ],
      );
    }
    if (a.intent === "Skepticism" || a.intent === "Source request")
      return pick(
        [
          "कृपया वह बिंदु बताएं जिसका स्रोत आप जानना चाहते हैं।",
          base,
          "तथ्यों की जाँच के लिए कृपया संबंधित दावे का उल्लेख करें। मूल दस्तावेज़ की तारीख और संदर्भ देखना आवश्यक है।",
        ],
        [
          "किस जानकारी की पुष्टि करनी है? कृपया बताएं।",
          "आपकी आपत्ति समझना चाहते हैं। पोस्ट की किस बात पर संदेह है? कोई आधिकारिक संदर्भ हो तो साझा करें।",
          "कृपया संबंधित अंश स्पष्ट करें ताकि उपलब्ध आधिकारिक सूचना से उसका मिलान किया जा सके।",
        ],
      );
    if (
      a.multiple ||
      (topic === "Chord line" && /बस्ती|गोरखपुर|delhi|दिल्ली/iu.test(text))
    )
      return pick(
        [
          "आपके सवालों में कई बिंदु हैं। कृपया सबसे ज़रूरी बिंदु बताएं।",
          base,
          "आपके उठाए प्रत्येक बिंदु की अलग जाँच ज़रूरी है। " + base,
        ],
        [
          "कृपया बताएं कि किस पहलू पर पहले जानकारी चाहिए।",
          "आपके सभी बिंदुओं पर ध्यान देना ज़रूरी है। " + base,
          "कृपया अपनी प्राथमिकता स्पष्ट करें। अलग-अलग विषयों की स्थिति के लिए उनके संबंधित दस्तावेज़ देखने होंगे।",
        ],
      );
    if (a.intent === "Train service support")
      return pick(
        [
          "यात्री ट्रेन की मांग का समर्थन करने के लिए धन्यवाद। 🙏",
          base,
          "आपके समर्थन के लिए आभार। कृपया अपनी यात्रा का मार्ग और उपयुक्त समय बताएं ताकि यात्रियों की आवश्यकता स्पष्ट हो सके।",
        ],
        [
          "आपके लिए किस समय ट्रेन सबसे उपयोगी होगी?",
          "आपके समर्थन से इस मांग को बल मिलता है। रोज़ की यात्रा में आप कहाँ से कहाँ जाते हैं और वापसी के लिए कौन सा समय ठीक रहेगा?",
          "यात्री रेल सेवा की आवश्यकता पर अपनी राय रखने के लिए धन्यवाद। कृपया प्राथमिक मार्ग का सुझाव दें।",
        ],
      );
    if (a.intent === "Stoppage request") {
      const request = /[0-9०-९]{5}/u.test(text)
        ? "इस ठहराव से किन यात्रियों को सुविधा मिलेगी?"
        : "कृपया ट्रेन का नाम या नंबर बताएं।";
      return pick(
        [
          request,
          base,
          "ठहराव के सुझाव के लिए धन्यवाद। " +
            request +
            " कृपया यात्रा की दिशा भी स्पष्ट करें।",
        ],
        [
          "ठहराव के संबंध में आपकी प्राथमिकता क्या है?",
          "ठहराव की ज़रूरत समझने के लिए कुछ और जानकारी उपयोगी होगी। " +
            request +
            " किस समय सबसे अधिक यात्री सफर करते हैं?",
          "कृपया प्रस्तावित ठहराव से लाभान्वित होने वाले यात्रियों और मार्ग का विवरण साझा करें।",
        ],
      );
    }
    if (
      warn ||
      implicit ||
      (a.question &&
        (topic === "Chord line" ||
          topic === "Train stops" ||
          topic === "Rail link"))
    ) {
      const detail =
        topic === "Chord line"
          ? "सर्वे, निर्माण की स्वीकृति और यात्री सेवा के फैसले अलग हैं। "
          : topic === "Train stops"
            ? "ठहराव की जाँच के लिए रेलवे की समय-सारिणी देखना ज़रूरी है। "
            : topic === "Survey"
              ? "सर्वे से निर्माण की मंज़ूरी की पुष्टि नहीं होती। "
              : "";
      return pick(
        [
          subject + " पर आधिकारिक जानकारी की जाँच ज़रूरी है।",
          implicit
            ? detail +
              subject +
              " की स्थिति और तारीख की पुष्टि रेलवे की आधिकारिक सूचना से ही हो सकती है। कोई दिनांकित सूचना उपलब्ध हो तो कृपया साझा करें।"
            : detail +
              (!a.question && !a.evidence
                ? subject +
                  " के बारे में किस सूचना का संदर्भ है? कोई आधिकारिक पत्र या लिंक हो तो कृपया बताएं।"
                : base),
          subject +
            " की स्थिति स्पष्ट करने के लिए संबंधित विभाग की दिनांकित सूचना आवश्यक है। कृपया उपलब्ध संदर्भ साझा करें।",
        ],
        [
          "क्या आपके पास " + subject + " से जुड़ी रेलवे की कोई सूचना है?",
          subject +
            " पर आपके संदेश के लिए धन्यवाद। " +
            detail +
            "बिना आधिकारिक सूचना के कोई तारीख बताना उचित नहीं होगा।",
          "कृपया " +
            subject +
            " से संबंधित सार्वजनिक दस्तावेज़ का लिंक या पत्र संख्या उपलब्ध कराएँ ताकि सही स्थिति की जाँच की जा सके।",
        ],
      );
    }
    const info = topic && facility[topic];
    if (info && a.intent.includes("Complaint")) {
      const [detail, where] = info;
      return pick(
        [
          "कृपया " + where + " बताएं।",
          detail + " कृपया " + where + " बताएं। निजी जानकारी साझा न करें।",
          subject +
            " की समस्या का ज़िक्र करने के लिए धन्यवाद। कृपया " +
            where +
            " की जानकारी दें ताकि सही स्थान पहचाना जा सके।",
        ],
        [
          detail,
          "आपकी परेशानी समझते हैं। " +
            detail +
            " आखिरी बार आपने यह समस्या कब देखी थी?",
          "कृपया " +
            subject +
            " से जुड़ी समस्या का संक्षिप्त विवरण दें और " +
            where +
            " का उल्लेख करें।",
        ],
      );
    }
    if (a.intent === "Agreement")
      return pick(
        [
          "आपकी सहमति के लिए धन्यवाद। 🙏",
          base,
          a.restoration
            ? "यात्री ट्रेन सेवा की बहाली की मांग के समर्थन के लिए समिति आपकी आभारी है।"
            : "इस विषय पर सहमति व्यक्त करने के लिए समिति की ओर से आपका आभार।",
        ],
        [
          "आपके समर्थन के लिए शुक्रिया।",
          a.restoration
            ? "आपके समर्थन से यात्री ट्रेन सेवा की बहाली की मांग को बल मिलता है। बहुत धन्यवाद।"
            : "आपने भी इस बात पर सहमति जताई, इसके लिए बहुत धन्यवाद।",
          "आपके समर्थन और सहभागिता के लिए समिति की ओर से धन्यवाद।",
        ],
      );
    if (a.intent === "Support")
      return pick(
        [
          "आपके समर्थन के लिए आभार। 🙏",
          base,
          "समिति के प्रयासों को प्रोत्साहित करने के लिए आपका आभार।",
        ],
        [
          "बहुत धन्यवाद! 🙏",
          "आपकी हौसला-अफ़ज़ाई के लिए धन्यवाद। यात्रियों के सुझाव भी सादर आमंत्रित हैं।",
          "आपके उत्साहवर्धक संदेश के लिए समिति की ओर से धन्यवाद।",
        ],
      );
    if (a.intent.includes("Complaint"))
      return pick(
        [
          "यह समस्या कहाँ और कब हुई?",
          base,
          "आपकी परेशानी समझते हैं। कृपया घटना का स्थान और समय बताएं।",
        ],
        [
          "कृपया संबंधित स्टेशन और समय बताएं।",
          "आपने जो दिक्कत बताई, क्या वह अभी भी बनी हुई है? निजी जानकारी के बिना स्थान और समय बताएं।",
          "समस्या की पहचान के लिए स्टेशन, समय और संबंधित सुविधा का विवरण उपयोगी होगा।",
        ],
      );
    return pick(
      [
        "कृपया अपनी प्राथमिकता बताएं।",
        base,
        subject +
          " पर अपनी बात रखने के लिए धन्यवाद। कृपया संबंधित स्टेशन या मार्ग का उल्लेख करें।",
      ],
      [
        "आपके अनुसार किस बात पर पहले ध्यान देना चाहिए?",
        subject +
          " पर आपकी राय जानना चाहेंगे। क्या आप अपनी यात्रा का एक उदाहरण दे सकते हैं? निजी जानकारी साझा न करें।",
        "आपके संदेश के लिए आभार। कृपया अपने सुझाव और उससे यात्रियों को होने वाले लाभ का संक्षिप्त विवरण दें।",
      ],
    );
  }
  return { ...ctx, variants: render() };
}

function recordLink(source: string) {
  try {
    const url = new URL(source);
    if (
      (url.protocol === "https:" || url.protocol === "http:") &&
      !url.username &&
      !url.password
    )
      return url.href;
  } catch {
    /* Some records only have a paper reference. */
  }
  return "";
}
export function relatedRecords(
  log: Entry[],
  station: string,
  ctx: ReturnType<typeof contextFor>,
) {
  if (!station) return [];
  const latest = new Map<string, Entry>();
  for (const entry of log) {
    const previous = latest.get(entry.topic);
    if (!previous || previous.revision < entry.revision)
      latest.set(entry.topic, entry);
  }
  const wanted = ctx.named.length ? ctx.named : ctx.topic ? [ctx.topic] : [];
  return [...latest.values()]
    .filter(
      (e) =>
        e.station === station &&
        (e.kind === "Project" ||
          e.evidence === "RTI reply" ||
          e.evidence === "Official notice"),
    )
    .map((e) => ({
      title: e.title,
      ref: { topic: e.topic, revision: e.revision },
      survey: e.proof?.claim_type === "Survey",
      type: e.evidence === "None" ? e.kind : e.evidence,
      date: e.document_date,
      link: recordLink(e.source),
      match: themes(e.title).some((t) => wanted.includes(t)),
      checked: !!e.source_checked,
    }))
    .sort(
      (a, b) =>
        Number(b.match) - Number(a.match) ||
        Number(b.checked) - Number(a.checked) ||
        (b.date ?? "").localeCompare(a.date ?? "") ||
        Number(b.type === "RTI reply") - Number(a.type === "RTI reply"),
    )
    .slice(0, 3);
}

export function sourceState(
  type: string,
  date: string | null,
  checked: boolean,
  today: string,
) {
  if (type !== "RTI reply" && type !== "Official notice") return "No document";
  if (
    !date ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(Date.parse(date)) ||
    new Date(date).toISOString().slice(0, 10) !== date
  )
    return "Check document date";
  if (date > today) return "Future document date";
  if (!checked) return "Document not checked";
  if (Date.parse(today) - Date.parse(date) >= 90 * 86400000)
    return "90+ days old · Check for updates";
  return "Document checked";
}

export function evidenceState(e: Entry, today: string) {
  return sourceState(e.evidence, e.document_date, !!e.source_checked, today);
}

// Only a fixed topic label and an ISO document date can enter this template.
// Dates describe the document itself, never an opening or approval.
export function sourceReply(
  r: { type: string; date: string | null; checked: boolean; match: boolean; survey?: boolean },
  topic: Topic | undefined,
  today: string,
) {
  if (!r.match || !topic || !Object.hasOwn(labels, topic)) return "";
  if (r.survey && r.checked)
    return "इस दस्तावेज़ में सर्वे का उल्लेख है। इससे निर्माण की मंज़ूरी या यात्री सेवा शुरू होने की तारीख की पुष्टि नहीं होती। यदि आपके पास रेलवे की नई सूचना है तो कृपया उसका सार्वजनिक लिंक साझा करें।";
  const subject = labels[topic];
  if (
    !r.date ||
    sourceState(r.type, r.date, r.checked, today) !== "Document checked"
  )
    return (
      subject +
      " पर ताज़ा स्थिति की पुष्टि के लिए रेलवे की हाल की सूचना ज़रूरी है। यदि आपके पास सार्वजनिक सूचना का लिंक है तो कृपया साझा करें।"
    );
  const date = new Date(r.date).toLocaleDateString("hi-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const source =
    r.type === "RTI reply"
      ? date + " के आरटीआई जवाब"
      : date + " की आधिकारिक सूचना";
  return (
    subject +
    " पर " +
    source +
    " में उस समय की जानकारी है। मौजूदा स्थिति के लिए रेलवे की नवीनतम सूचना देखना ज़रूरी है।"
  );
}

function words(s: string) {
  return (
    s
      .normalize("NFC")
      .toLowerCase()
      .replace(/https?:\/\/\S+|#[\p{L}\p{N}\p{M}_]+/gu, " ")
      .match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
  );
}
function pairs(tokens: string[]) {
  return new Set(tokens.slice(1).map((t, i) => tokens[i] + " " + t));
}
// Keep word order in the comparison. Even a close match is only a review hint.
export function duplicateReply(
  body: string,
  items: Item[],
  platform: string,
  id?: number,
) {
  const tokens = words(body);
  if (!tokens.length) return;
  const key = tokens.join(" ");
  const left = pairs(tokens);
  let near;
  for (const item of items) {
    if (item.kind !== "Reply" || item.platform !== platform || item.id === id)
      continue;
    const other = words(item.body);
    if (other.join(" ") === key)
      return { id: item.id, state: item.state, exact: true };
    if (near || Math.min(tokens.length, other.length) < 7) continue;
    const right = pairs(other);
    let overlap = 0;
    for (const pair of left) if (right.has(pair)) overlap++;
    if (2 * overlap >= 0.84 * (left.size + right.size))
      near = { id: item.id, state: item.state, exact: false };
  }
  return near;
}

export function checkClaim(text: string) {
  return /मंज़?ूरी (?:मिल|हो)|(?:स्वीकृत|मंज़?ूर|चालू|शुरू|स्वीकृति प्रदान|फाइनल) (?:है|हुई|हुआ|किया|की गई|कर|हो)|(?:ट्रेन|गाड़ी).{0,36}(?:चलेगी|शुरू होगी)|सर्वे (?:पूरा|हुआ)|तारीख तय|\b(?:confirmed|approved|sanctioned|will start|will run|shuru hogi|manzoori mil)\b/iu.test(
    text.normalize("NFC"),
  );
}
