// Local rules only. Never send a message to an external classifier.
const normalize = (text) =>
  text
    .normalize("NFKC")
    .replace(/[\u200B-\u200F\uFEFF]/gu, "")
    .toLowerCase();
export function privateReply(text) {
  return /(?:\p{Nd}[\s.()+/-]*){10}|[\p{L}\p{M}\d_.+-]{1,128}\s*@\s*[\p{L}\d.-]+\.[\p{L}]{2,}|\bp[\s.-]*n[\s.-]*r\b|पी\s*एन\s*आर/iu.test(
    normalize(text),
  );
}

const offer =
  /free money|guaranteed income|earn daily|पैसे कमाए|रोज़? कमाएं|double your money|घर बैठे कमाए|ghar baithe kama|join (?:my|our) (?:group|channel)|promo code|dm for (?:price|offer)|buy now/iu;
const link =
  /(?:https?:\/\/\S+\s*){2}|(?:^|[^\w.-])(?:t\.me|wa\.me|bit\.ly|tinyurl\.com|chat\.whatsapp\.com|cutt\.ly)\/|https?:\/\/[^\s/]+@/iu;
const abuse =
  /(?:^|[^\p{L}\p{M}\p{N}])(?:chu+tiy[ae]|madarchod|bhenchod|behenchod|gaandu|gandu|haram[kq]hor|चूतिया|चूतिये|चुतिया|मादरचोद|बहनचोद|भोसड़ीके|गांडू|हरामखोर)(?![\p{L}\p{M}\p{N}])/iu;
export function spam(text) {
  const value = normalize(text);
  return link.test(value) || offer.test(value) || abuse.test(value);
}
export const labels = {
  private: "Possible personal details",
  shortened: "Incomplete text",
  abuse: "Possible abuse",
  link: "Suspicious link",
  repeat: "Repeated promotion",
  promotion: "Possible promotion",
  edited: "Comment changed",
  manual: "Team decision",
};
/** @returns {keyof typeof labels | null} */
export function reasonFor(comment, siblings = []) {
  const text = normalize(comment.text);
  if (comment.hidden || privateReply(text)) return "private";
  if (comment.truncated) return "shortened";
  if (abuse.test(text)) return "abuse";
  if (offer.test(text) || link.test(text)) {
    const key = text.replace(/\s+/gu, " ").trim();
    if (
      siblings.some(
        (other) =>
          other.id !== comment.id &&
          !other.own &&
          !other.hidden &&
          normalize(other.text).replace(/\s+/gu, " ").trim() === key,
      )
    )
      return "repeat";
    return link.test(text) ? "link" : "promotion";
  }
  return null;
}
export const ignored = (comment) => comment.moderation?.action === "Ignore";
export const blocked = (comment) =>
  ignored(comment) ||
  comment.moderation?.action === "Changed" ||
  (!comment.moderation && spam(comment.text));
/** @returns {keyof typeof labels | null} */
export function reviewReason(comment, siblings) {
  if (comment.moderation?.action === "Changed") return "edited";
  return comment.moderation ? null : reasonFor(comment, siblings);
}
