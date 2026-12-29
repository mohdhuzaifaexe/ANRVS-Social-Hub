export const stations = [
  "Tanda",
  "Akbarpur Junction",
  "Malipur",
  "Surapur",
  "Katehari",
  "Jafarganj",
] as const;
export const ideas = [
  [
    "Passenger service to Tanda",
    "टांडा से अकबरपुर के बीच यात्री ट्रेन की बहाली हमारी मांग है। आपकी रोज़ की यात्रा के लिए कौन सा समय सबसे उपयोगी होगा?",
  ],
  [
    "Seating and shelter",
    "अकबरपुर जंक्शन पर किस प्लेटफॉर्म पर बैठने की जगह या शेड की सबसे ज़्यादा ज़रूरत है? कृपया अपना हाल का अनुभव बताएं।",
  ],
  [
    "Water and ticket facilities",
    "मालीपुर स्टेशन पर पेयजल और टिकट लेने की सुविधा का आपका अनुभव कैसा रहा? सुधार के लिए सुझाव दें।",
  ],
  [
    "Access to passenger trains",
    "सूरापुर के यात्रियों को ट्रेन पकड़ने के लिए कितनी दूर जाना पड़ता है? अपने क्षेत्र की ज़रूरत बताएं।",
  ],
  ["Station access", "कटेहरी स्टेशन तक पहुँचने में आपको सबसे बड़ी दिक्कत क्या आती है?"],
  [
    "Passenger amenities",
    "जाफरगंज स्टेशन पर किस यात्री सुविधा को पहले सुधारना चाहिए और क्यों?",
  ],
];
export const platforms = ["Facebook", "Instagram", "X"] as const;
export const categories = [
  "Demand",
  "Question",
  "Feedback",
  "Official update",
] as const;
export type Member = {
  id: number;
  name: string;
  role: "Admin" | "Creator" | "Reviewer" | "Viewer";
};
export type Draft = {
  title: string;
  station: string;
  platform: string;
  kind: "Post" | "Reply";
  body: string;
  incoming: string;
  category: string;
  source: string;
};
export type Item = Draft & {
  id: number;
  revision: number;
  state: string;
  note: string;
  author: number;
  writer: string;
  updated: string;
  permalink: string;
};
export type Desk = {
  hasRecovery: boolean;
  invites: { invite_id: number; role: string; expires: string }[];
  me: Member;
  members: (Member & {
    active: boolean;
    access_version: number;
    last_login: string | null;
    session_count: number | null;
  })[];
  items: Item[];
  events: {
    id: number;
    name: string;
    action: string;
    title: string;
    happened: string;
  }[];
};
export function idea(index: number, platform: string): Draft {
  const [title, text] = ideas[index];
  const suffix =
    platform === "Instagram"
      ? "\n\n#AmbedkarNagar #Railway #ANRVS"
      : platform === "X"
        ? " #ANRVS"
        : "\n\nकृपया निजी जानकारी साझा न करें।\n— अम्बेडकर नगर रेलवे विकास समिति";
  return {
    kind: "Post",
    title,
    station: stations[index],
    platform,
    body: text + suffix,
    incoming: "",
    category: index === 0 ? "Demand" : "Question",
    source: "",
  };
}
// Only replace unmodified station templates. Ask before relabelling custom text.
export function changeStation(draft: Draft, station: string): Draft | null {
  const from = stations.findIndex((name) => name === draft.station);
  const to = stations.findIndex((name) => name === station);
  if (draft.station === station) return draft;
  if (draft.kind === "Post" && from >= 0 && to >= 0) {
    const original = idea(from, draft.platform);
    if (
      draft.title === original.title &&
      draft.body === original.body &&
      draft.category === original.category &&
      !draft.source &&
      !draft.incoming
    )
      return idea(to, draft.platform);
  }
  if (draft.body || draft.title || draft.source || draft.incoming) return null;
  return { ...draft, station };
}

export function suggest(comment: string) {
  if (
    /(?:^|[^\p{L}\p{M}\p{N}])(?:कब(?:से|तक)?|kab|when|approved|date|start|survey)(?![\p{L}\p{M}\p{N}])|तारीख|मंजूर|शुरू|तिथि|सर्वे|घोषणा/iu.test(
      comment,
    )
  )
    return "आपका सवाल महत्वपूर्ण है। तारीख या मंज़ूरी की पुष्टि के लिए रेलवे का आधिकारिक आदेश ज़रूरी है। यदि आपके पास संबंधित पत्र का लिंक है, तो कृपया साझा करें।";
  if (
    /समस्या|दिक्कत|खराब|शिकायत|गंदगी|पानी|complaint|problem|broken|बंद|बन्द|dikkat/i.test(
      comment,
    )
  )
    return "समस्या बताने के लिए धन्यवाद। कृपया स्टेशन, प्लेटफॉर्म और समय बताएं ताकि सही जगह की जानकारी मिल सके। यहाँ मोबाइल नंबर या टिकट की निजी जानकारी साझा न करें।";
  if (/समर्थन|धन्यवाद|बधाई|support|thanks|बहुत अच्छी|साथ हैं/i.test(comment))
    return "समर्थन के लिए आपका धन्यवाद। यात्रियों की ज़रूरतों को उठाने में आपका साथ हमारे लिए महत्वपूर्ण है।";
  return "अपनी बात रखने के लिए धन्यवाद। कृपया बताएं कि आपके अनुसार किस बदलाव से यात्रियों को सबसे अधिक लाभ होगा।";
}
