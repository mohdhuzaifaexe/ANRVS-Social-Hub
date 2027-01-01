export const stations = [
  "Tanda",
  "Akbarpur Junction",
  "Malipur",
  "Surapur",
  "Katehari",
  "Jafarganj",
] as const;
// Setup restores these six permanent keys on each start. Display names and codes can change.
export function isBuiltInStation(key: string) {
  return stations.some((station) => station === key);
}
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
export type Media = {
  hasCrops?: boolean;
  used?: boolean;
  crop_of?: number | null;
  crop_rect?: { left: number; top: number; width: number; height: number } | null;
  id: number;
  station: string | null;
  uploader: number;
  writer: string;
  filename: string;
  caption: string;
  alt: string;
  format: "jpeg" | "png" | "webp";
  width: number;
  height: number;
  bytes: number;
  uploaded: string;
  revision: number;
};
export type Draft = {
  sourceRef?: import("./source-review").SourceRef | null;
  mediaPlan?: import("./image-plan").ImagePlan;
  facebook_comment?: string | null;
  images?: number[];
  title: string;
  station: string;
  platform: string;
  kind: "Post" | "Reply";
  body: string;
  incoming: string;
  category: string;
  source: string;
};
export type ReplyTemplate = { id: number; topic: string; body: string; revision: number };
export type Campaign = {
  stations?: string[];
  topics?: string[];
  id: number;
  name: string;
  goal: string;
  starts: string;
  ends: string;
  revision: number;
};
export type Item = Draft & {
  reviewer_id?: number | null;
  comment_blocked?: boolean;
  schedule_status?: "Scheduled" | "Cancelled" | "Failed" | "Published" | "Unconfirmed" | "Recorded" | null;
  schedule_note?: string | null;
  schedule_admin?: string | null;
  schedule_at?: string | null;
  schedule_updated?: string | null;
  schedule_page?: string | null;
  facebook_delivery?: "Unconfirmed" | "Rejected" | "Sent" | null;
  facebook_post_id?: string | null;
  facebook_reply_id?: string | null;
  version_group: number | null;
  due: string | null;
  assignee: number | null;
  campaign: number | null;
  id: number;
  revision: number;
  state: string;
  note: string;
  author: number;
  writer: string;
  updated: string;
  permalink: string;
};
// A pending or uncertain send must keep its guard, even after a restart.
export function canReopenFacebookReply(item: Item, member: Member) {
  return (
    member.role !== "Viewer" &&
    member.id === item.author &&
    item.state === "Approved" &&
    item.kind === "Reply" &&
    item.platform === "Facebook" &&
    !!item.facebook_comment &&
    !item.permalink &&
    !item.facebook_reply_id &&
    (item.facebook_delivery == null || item.facebook_delivery === "Rejected")
  );
}

export function canReopenFacebookPost(item: Item, member: Member) {
  if (item.schedule_status === "Scheduled") return false;
  return (
    member.role !== "Viewer" && member.id === item.author &&
    item.state === "Approved" && item.kind === "Post" &&
    item.platform === "Facebook" && !item.facebook_comment &&
    !item.permalink && !item.facebook_post_id && !item.facebook_reply_id &&
    (item.facebook_delivery == null || item.facebook_delivery === "Rejected")
  );
}

export function canReopenPost(item: Item, member: Member) {
  if (item.platform === "Facebook") return canReopenFacebookPost(item, member);
  return (item.platform === "Instagram" || item.platform === "X") &&
    item.kind === "Post" && item.state === "Approved" && member.role !== "Viewer" &&
    item.author === member.id && !item.permalink && !item.facebook_delivery &&
    !item.facebook_post_id && !item.facebook_comment && !item.facebook_reply_id &&
    item.schedule_status !== "Scheduled";
}

export type Station = {
  station: string;
  name: string;
  hindi: string;
  code: string;
  revision: number;
};
export const stages = {
  Issue: ["Reported", "Following up", "Resolved"],
  Demand: ["Proposed", "Submitted", "Following up", "Closed"],
  Project: ["Proposed", "Sanctioned", "In progress", "Completed"],
} as const;
export const kinds = ["Issue", "Demand", "Project"] as const;
export const evidenceTypes = ["None", "RTI reply", "Official notice"] as const;
export const claimTypes = [
  "Petition", "Field report", "Survey", "Project sanction", "Tender", "Work order",
  "Operating notice", "Railway response", "Other",
] as const;
export type StationProof = {
  issuer: string; page_ref: string; excerpt: string; claim_type: typeof claimTypes[number] | "";
  issue_owner: number | null; original_post: string; correction_url: string; resolution_proof: string;
  reviewer: number | null; reviewed_at: string | null;
};
export type Entry = {
  actor?: number;
  proof?: StationProof | null;
  tracker?: { system: string; batch: string; operation: string; id: string; code: string; date: string; url: string; updated: string } | null;
  topic: string;
  revision: number;
  station: string;
  kind: keyof typeof stages;
  title: string;
  notes: string;
  status: string;
  author: number;
  editor: string;
  updated: string;
  evidence: (typeof evidenceTypes)[number];
  reference: string;
  source: string;
  document_date: string | null;
  follow_up: string | null;
  source_checked: boolean;
};
export type FacebookComment = {
  moderation?: { action: "Ignore" | "Restore" | "Allow" | "Changed"; version: number; actor: number; at: string; reason: keyof typeof import("./moderation.mjs").labels };
  own?: "Page" | "Profile" | "Manual";
  authorUnknown?: boolean;
  arrival?: number;
  assignee?: number | null;
  assignmentVersion?: number;
  id: string;
  text: string;
  created: string;
  hidden: boolean;
  truncated: boolean;
  replyCheck?: { checked: string; found: boolean; complete?: boolean };
};
export type CommentThread = { synced: string; comments: FacebookComment[]; atLimit?: boolean };
export function facebookCommentLink(key: string) {
  const [page, post, comment] = key.split(":");
  return "https://www.facebook.com/" + page + "/posts/" + post.split("_").pop() +
    "?comment_id=" + comment.split("_").pop();
}
export type FacebookPost = {
  id: string;
  text: string;
  published: string;
  link: string;
  photo: string | null;
  reactions: number | null;
  comments: number | null;
  shares: number | null;
};
export type Desk = {
  sourceReady?: boolean;
  sourceDecisions?: import("./source-review").SourceDecision[];
  proofReady?: boolean;
  hosted?: boolean;
  preview?: boolean;
  replySetupIssues?: string[];
  replyAssistance?: "off" | "sample" | "ollama" | "gemini";
  unreadComments: number;
  schedules: {id:number; item:number; status:string; note:string; actor:string; due:string}[];
  facebook: {
    setupPage?: string;
    insights_grant: boolean | null;
    scheduler: boolean;
    post_grant: boolean | null;
    synced: string | null;
    sync_notice: string | null;
    page_id: string | null;
    name: string | null;
    status: "Disconnected" | "Verified" | "Reconnect" | "Check failed";
    verified: string | null;
    checked: string | null;
    revision: number;
    ready: boolean;
  };
  mediaStats: { total: number; bytes: number; stations: string[] };
  media: Media[];
  campaigns: Campaign[];
  editorialReady?: boolean;
  templates?: ReplyTemplate[];
  directory: Station[];
  log: Entry[];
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
// Use the legacy key for fixed campaigns, never a row's position in the list.
export function promptFor(entry: Station): string[] {
  const i = stations.findIndex((name) => name === entry.station);
  const original = [
    "टांडा",
    "अकबरपुर जंक्शन",
    "मालीपुर",
    "सूरापुर",
    "कटेहरी",
    "जाफरगंज",
  ];
  if (i < 0)
    return [
      entry.name + " passenger feedback",
      entry.hindi +
        " स्टेशन पर यात्रियों की सुविधा के लिए सबसे पहले क्या सुधार होना चाहिए? अपना अनुभव बताएं।",
    ];
  return [
    i === 0 ? "Passenger service to " + entry.name : ideas[i][0],
    ideas[i][1].replace(original[i], () => entry.hindi),
  ];
}
export function idea(
  index: number,
  platform: string,
  directory?: Station[],
): Draft {
  const row = directory?.[index];
  const station = row?.station ?? stations[index];
  const [title, text] = row ? promptFor(row) : ideas[index];
  const suffix =
    platform === "Instagram"
      ? "\n\n#AmbedkarNagar #Railway #ANRVS"
      : platform === "X"
        ? " #ANRVS"
        : "\n\nकृपया निजी जानकारी साझा न करें।\n— अम्बेडकर नगर रेलवे विकास समिति";
  return {
    kind: "Post",
    title,
    station,
    platform,
    body: text + suffix,
    incoming: "",
    category: station === "Tanda" ? "Demand" : "Question",
    source: "",
  };
}
// Only replace unmodified station templates. Ask before relabelling custom text.
export function changeStation(
  draft: Draft,
  station: string,
  directory?: Station[],
): Draft | null {
  const keys = directory?.map((s) => s.station) ?? stations;
  const from = keys.findIndex((name) => name === draft.station);
  const to = keys.findIndex((name) => name === station);
  if (draft.station === station) return draft;
  if (draft.images?.length) return null;
  if (draft.kind === "Post" && from >= 0 && to >= 0) {
    const original = idea(from, draft.platform, directory);
    if (
      draft.title === original.title &&
      draft.body === original.body &&
      draft.category === original.category &&
      !draft.source &&
      !draft.incoming
    )
      return idea(to, draft.platform, directory);
  }
  if (draft.body || draft.title || draft.source || draft.incoming) return null;
  return { ...draft, station };
}

export function topicDraft(row: Station, entry: Entry): Draft {
  const question =
    entry.kind === "Demand"
      ? "इस मांग पर आपकी क्या राय है?"
      : entry.kind === "Project"
        ? "इस विषय पर रेलवे से आप क्या जानकारी चाहेंगे?"
        : "इस विषय पर आपका हाल का अनुभव कैसा रहा?";
  return {
    kind: "Post",
    station: row.station,
    platform: "Facebook",
    title: entry.title,
    category: "Question",
    incoming: "",
    source: entry.source,
    body:
      row.hindi +
      " • " +
      entry.title +
      "\n\n" +
      question +
      " कृपया निजी जानकारी साझा न करें।",
  };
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

export function canAdapt(item: Item, member: Member) {
  if (item.schedule_status === "Scheduled") return false;
  return (
    item.kind === "Post" &&
    member.role !== "Viewer" &&
    (item.author === member.id ||
      (["Admin", "Reviewer"].includes(member.role) &&
        ["Approved", "Shared"].includes(item.state)))
  );
}

// A writing aid for standard posts, not a substitute for X's full URL and emoji parser.
// https://docs.x.com/fundamentals/counting-characters
export function estimateX(text: string) {
  const normalized = text
    .trim()
    .normalize("NFC")
    .replace(/https?:\/\/[^\s]+/giu, (candidate) => {
      // Keep sentence punctuation outside a shortened URL, including Hindi danda.
      const suffix = candidate.match(/[.,!?;:।॥…]+$/u)?.[0] ?? "";
      const link = candidate.slice(0, candidate.length - suffix.length);
      try {
        return new URL(link).hostname ? "a".repeat(23) + suffix : candidate;
      } catch {
        return candidate;
      }
    });
  let weight = 0;
  for (const { segment } of new Intl.Segmenter("en", {
    granularity: "grapheme",
  }).segment(normalized)) {
    if (/\p{Emoji_Presentation}|\uFE0F|\u20E3/u.test(segment)) {
      weight += 2;
      continue;
    }
    for (const ch of segment) {
      const n = ch.codePointAt(0)!;
      weight +=
        n <= 4351 ||
        (n >= 8192 && n <= 8205) ||
        (n >= 8208 && n <= 8223) ||
        (n >= 8242 && n <= 8247)
          ? 1
          : 2;
    }
  }
  return weight;
}

// Local validation only. Never visit pasted URLs or retain tracking parameters.
export function xPostLink(value: string) {
  const match = /^https:\/\/(?:(?:www|mobile)\.)?(?:x|twitter)\.com\/([a-z0-9_]{1,15}|i\/web)\/status\/([1-9][0-9]{0,18})(?:\/(?:photo|video)\/[1-4])?\/?(?:[?#][^\s]*)?$/i.exec(value.trim());
  if (!match) return null;
  const [, handle, id] = match;
  return { id, url: "https://x.com/" + handle + "/status/" + id };
}
