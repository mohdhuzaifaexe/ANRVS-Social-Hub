import type { Draft, Media } from "./desk";

export const shapes = ["Original", "1:1", "4:5", "16:9"] as const;
export const rightsOptions = [
  "Pending",
  "Team owned",
  "Permission granted",
  "Credit required",
] as const;
export type ImageReview = {
  revision: number;
  alt: string;
  rights: (typeof rightsOptions)[number];
  credit: string;
  crop?: { shape: (typeof shapes)[number]; x: number; y: number };
};
export type ImagePlan = Record<number, ImageReview>;

export function reviewFor(m: Media, plan?: ImagePlan): ImageReview {
  return (
    plan?.[m.id] ?? {
      revision: m.revision,
      alt: m.alt,
      rights: "Pending",
      credit: "",
    }
  );
}
export function planFor(images: Media[], plan?: ImagePlan): ImagePlan {
  return Object.fromEntries(images.map((m) => [m.id, reviewFor(m, plan)]));
}
export function newPlatformPlan(images: Media[], plan?: ImagePlan): ImagePlan {
  return Object.fromEntries(
    images.map((m) => [
      m.id,
      {
        ...reviewFor(m, plan),
        rights: "Pending" as const,
        credit: "",
      },
    ]),
  );
}

// Calculate the identical integer rectangle in the browser and on the server.
export function cropBox(
  m: Pick<Media, "width" | "height">,
  crop?: ImageReview["crop"],
) {
  if (!crop || crop.shape === "Original")
    return { left: 0, top: 0, width: m.width, height: m.height };
  const [w, h] = crop.shape.split(":").map(Number);
  const n = Math.floor(Math.min(m.width / w, m.height / h));
  const width = n * w,
    height = n * h;
  return {
    width,
    height,
    left: Math.round(((m.width - width) * crop.x) / 100),
    top: Math.round(((m.height - height) * crop.y) / 100),
  };
}
export function reviewIssue(
  review: Pick<ImageReview, "alt" | "rights" | "credit">,
  body: string,
) {
  if (!review.alt.trim()) return "Add alt text describing this image.";
  if (review.rights === "Pending")
    return "Confirm the right to use this image on this platform.";
  if (review.rights === "Credit required" && !review.credit.trim())
    return "Enter the required credit.";
  if (review.credit.trim() && !body.includes(review.credit.trim()))
    return "Include the exact credit in this version’s caption.";
  return "";
}
export function altDelivery(platform: Draft["platform"]) {
  return platform === "Facebook"
    ? "Facebook receives the caption and photos only. Alt text stays in the Hub."
    : platform +
        " is shared manually. Copy the alt text into the platform when posting.";
}
