"use client";
import type { Media } from "../lib/desk";
import {
  altDelivery,
  cropBox,
  reviewFor,
  reviewIssue,
  rightsOptions,
  shapes,
  type ImagePlan,
  type ImageReview,
} from "../lib/image-plan";
import { ArrowLeft, ArrowRight, X } from "lucide-react";

export function PhotoPreview({
  image,
  review,
}: {
  image: Media;
  review: ImageReview;
}) {
  const { left, top, width, height } = cropBox(image, review.crop);
  if (!width || !height)
    return (
      <small role="alert">
        This image is too small for this crop. Choose Original.
      </small>
    );
  return (
    <div
      className="photo-frame"
      style={{
        aspectRatio: width + " / " + height,
        maxWidth: Math.max(1, (218 * width) / height),
      }}
    >
      <img
        alt={review.alt}
        src={"/api/hub?image=" + image.id + "&size=thumb"}
        style={{
          width: (image.width / width) * 100 + "%",
          height: (image.height / height) * 100 + "%",
          left: (-left / width) * 100 + "%",
          top: (-top / height) * 100 + "%",
        }}
      />
    </div>
  );
}

export function ImageReviewFields({
  images,
  plan,
  platform,
  body,
  update,
  order,
  detach = false,
  busy,
}: {
  images: Media[];
  plan?: ImagePlan;
  platform: string;
  body: string;
  busy: boolean;
  update: (v: ImagePlan) => void;
  order: (ids: number[]) => void;
  detach?: boolean;
}) {
  if (!images.length) return null;
  const ids = images.map((m) => m.id);
  function move(i: number, step: number) {
    const next = [...ids];
    [next[i], next[i + step]] = [next[i + step], next[i]];
    order(next);
  }
  return (
    <fieldset className="photo-plan" disabled={busy}>
      <legend>{platform} image review</legend>
      <small>
        {altDelivery(platform)} Rights and credits apply to this version only.
      </small>
      {images.map((m, i) => {
        const value = reviewFor(m, plan);
        const set = (fields: Partial<ImageReview>) =>
          update({ ...plan, [m.id]: { ...value, ...fields } });
        const crop = value.crop ?? { shape: "Original", x: 50, y: 50 };
        const box = cropBox(m, crop);
        const issue = reviewIssue(value, body);
        const number = i + 1;
        return (
          <div className="photo-row" key={m.id}>
            <div className="asset-head">
              <strong>
                {number} · {m.filename}
              </strong>
              <div className="photo-tools">
                <button
                  type="button"
                  disabled={i === 0}
                  aria-label={"Move image " + number + " earlier"}
                  onClick={() => move(i, -1)}
                >
                  <ArrowLeft size={16} />
                </button>
                <button
                  type="button"
                  disabled={number === ids.length}
                  aria-label={"Move image " + number + " later"}
                  onClick={() => move(i, 1)}
                >
                  <ArrowRight size={16} />
                </button>
                {detach && (
                  <button
                    type="button"
                    aria-label={"Detach image " + number}
                    onClick={() => order(ids.filter((id) => id !== m.id))}
                  >
                    <X size={16} />
                  </button>
                )}
              </div>
            </div>
            {m.crop_of && (
              <small>
                Saved crop of{" "}
                <a
                  target="_blank"
                  rel="noreferrer"
                  href={"/api/hub?image=" + m.crop_of}
                >
                  photo #{m.crop_of}
                </a>
                . To use the full source, replace this attachment in the draft.
              </small>
            )}
            <div className="photo-preview">
              <PhotoPreview image={m} review={value} />
            </div>
            <div className="photo-settings">
              <label>
                Crop
                <select
                  aria-label={platform + " crop for image " + number}
                  value={crop.shape}
                  onChange={(e) =>
                    set({
                      crop: {
                        ...crop,
                        shape: e.target.value as typeof crop.shape,
                      },
                    })
                  }
                >
                  {shapes.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              <small>
                {box.width} × {box.height} px
                <br />
                {box.width === m.width && box.height === m.height
                  ? "Original framing"
                  : "Separate copy on save"}
              </small>
            </div>
            {(["x", "y"] as const).map(
              (axis) =>
                (axis === "x"
                  ? box.width < m.width
                  : box.height < m.height) && (
                  <label key={axis}>
                    {axis === "x" ? "Horizontal" : "Vertical"} position ·{" "}
                    {crop[axis]}%
                    <input
                      type="range"
                      min="0"
                      max="100"
                      value={crop[axis]}
                      onChange={(e) =>
                        set({
                          crop: { ...crop, [axis]: Number(e.target.value) },
                        })
                      }
                    />
                  </label>
                ),
            )}
            <label>
              Alt text
              <textarea
                dir="auto"
                required
                rows={2}
                maxLength={500}
                value={value.alt}
                onChange={(e) => set({ alt: e.target.value })}
              />
            </label>
            <label>
              Usage rights
              <select
                aria-label={platform + " usage rights for image " + number}
                value={value.rights}
                onChange={(e) =>
                  set({ rights: e.target.value as ImageReview["rights"] })
                }
              >
                {rightsOptions.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            <label>
              Credit{" "}
              {value.rights === "Credit required" ? "(required)" : "(optional)"}
              <input
                dir="auto"
                placeholder="Exact wording in the post caption"
                value={value.credit}
                maxLength={200}
                onChange={(e) => set({ credit: e.target.value })}
              />
            </label>
            <small className={issue ? "photo-warning" : "photo-ok"}>
              {issue || "Ready for editorial review"}
            </small>
          </div>
        );
      })}
    </fieldset>
  );
}
