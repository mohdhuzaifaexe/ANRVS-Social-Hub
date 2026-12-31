"use client";
import { ImageReviewFields } from "./image-review";
import { attached } from "./media";
import {
  newPlatformPlan,
  planFor,
  reviewFor,
  reviewIssue,
  type ImagePlan,
} from "../lib/image-plan";
import { adaptCaption } from "../lib/assistant";
import { indiaDay } from "../lib/calendar";
import { useState } from "react";
import { ArrowRight, Files, Info } from "lucide-react";
import {
  canAdapt,
  estimateX,
  platforms,
  type Desk,
  type Item,
} from "../lib/desk";

export function CaptionHint({
  platform,
  body,
  photos,
}: {
  platform: string;
  body: string;
  photos: number;
}) {
  const weight = platform === "X" ? estimateX(body) : null;
  const needsImage = platform === "Instagram" && photos === 0;
  const over = weight !== null && weight > 280;
  return (
    <small className="caption-hint" data-warning={needsImage || over}>
      {needsImage || over ? <Info size={15} /> : null}
      {needsImage
        ? "Add a photo before sharing on Instagram."
        : weight !== null
          ? "X estimate · " +
            weight +
            " / 280" +
            (over ? " · Above the standard estimate. Check your limit in X." : " · Confirm your limit in X.")
          : Array.from(body.trim()).length.toLocaleString("en-IN") +
            " characters"}
    </small>
  );
}
export function versionsOf(item: Item, desk: Desk) {
  if (!item.version_group) return [item];
  return desk.items.filter((i) => i.version_group === item.version_group);
}
export function Versions({
  item,
  desk,
  busy,
  open,
  start,
}: {
  item: Item;
  desk: Desk;
  busy: boolean;
  open: (i: Item) => void;
  start: () => void;
}) {
  if (item.kind !== "Post") return null;
  const linked = versionsOf(item, desk);
  const allow = canAdapt(item, desk.me) && linked.length < platforms.length;
  if (linked.length === 1 && !allow) return null;
  return (
    <section className="versions" aria-label="Platform versions">
      <div className="version-title">
        <strong>Platform versions</strong>
        {allow && (
          <button disabled={busy} onClick={start}>
            <Files /> Create versions
          </button>
        )}
      </div>
      {linked.length === 1 ? (
        <small>Reuse this post and its images on another platform.</small>
      ) : (
        <div className="version-links">
          {platforms.map((platform) => {
            const version = linked.find((i) => i.platform === platform);
            if (!version) return null;
            const current = version.id === item.id;
            return (
              <button
                key={platform}
                aria-current={current ? "page" : undefined}
                disabled={busy || current}
                onClick={() => open(version)}
              >
                <span>{platform}</span>
                <small>{version.state}</small>
                {!!version.images?.length && (
                  <small>
                    {version.images.length}{" "}
                    {version.images.length === 1 ? "photo" : "photos"} ·{" "}
                    {attached(desk, version.images).some((m) =>
                      reviewIssue(
                        reviewFor(m, version.mediaPlan),
                        version.body,
                      ),
                    )
                      ? "Check rights"
                      : "Rights checked"}
                  </small>
                )}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function VersionEditor({
  item,
  desk,
  busy,
  cancel,
  save,
}: {
  item: Item;
  desk: Desk;
  busy: boolean;
  cancel: () => void;
  save: (
    targets: {
      platform: string;
      body: string;
      images: number[];
      mediaPlan: ImagePlan;
    }[],
  ) => void;
}) {
  const linked = versionsOf(item, desk);
  const choices = platforms.filter(
    (p) => !linked.some((i) => i.platform === p),
  );
  const [selected, setSelected] = useState<string[]>([]);
  const [captions, setCaptions] = useState<Record<string, string>>({});
  const [orders, setOrders] = useState<Record<string, number[]>>({});
  const [plans, setPlans] = useState<Record<string, ImagePlan>>({});
  const order = (p: string) => orders[p] ?? item.images ?? [];
  const initial = newPlatformPlan(attached(desk, item.images), item.mediaPlan);
  const plan = (p: string) => plans[p] ?? initial;
  const photos = item.images?.length ?? 0;
  const chosen = choices.filter((p) => selected.includes(p));
  const [day] = useState(() => indiaDay(Date.now()));
  const caption = (p: string) =>
    captions[p] ?? adaptCaption(item, desk, day, p) ?? item.body;
  return (
    <form
      className="version-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (chosen.length && !busy)
          save(
            chosen.map((platform) => ({
              platform,
              body: caption(platform),
              images: order(platform),
              mediaPlan: planFor(
                attached(desk, order(platform)),
                plan(platform),
              ),
            })),
          );
      }}
    >
      <div className="version-source">
        <strong>{item.title}</strong>
        <small>
          From {item.platform} ·{" "}
          {desk.directory.find((s) => s.station === item.station)?.name ??
            item.station}{" "}
          · {photos} {photos === 1 ? "image" : "images"}
        </small>
        {photos > 0 && (
          <div>
            {item.images?.map((id) => (
              <img
                key={id}
                src={"/api/hub?image=" + id + "&size=thumb"}
                alt={initial[id]?.alt ?? ""}
              />
            ))}
          </div>
        )}
      </div>
      <fieldset disabled={busy}>
        <legend>Choose platforms</legend>
        <div className="version-links">
          {choices.map((p) => (
            <label key={p}>
              <input
                type="checkbox"
                checked={selected.includes(p)}
                onChange={(e) =>
                  setSelected(
                    e.target.checked
                      ? [...selected, p]
                      : selected.filter((v) => v !== p),
                  )
                }
              />
              {p}
            </label>
          ))}
        </div>
      </fieldset>
      {chosen.map((p) => (
        <div className="version-caption" key={p}>
          <label>
            {p} caption
            <textarea
              dir="auto"
              rows={4}
              required
              maxLength={5000}
              value={caption(p)}
              disabled={busy}
              onChange={(e) =>
                setCaptions({ ...captions, [p]: e.target.value })
              }
            />
          </label>
          <CaptionHint platform={p} body={caption(p)} photos={photos} />
          <ImageReviewFields
            images={attached(desk, order(p))}
            platform={p}
            body={caption(p)}
            busy={busy}
            plan={plan(p)}
            update={(v) => setPlans({ ...plans, [p]: v })}
            order={(ids) => setOrders({ ...orders, [p]: ids })}
          />
        </div>
      ))}
      <small>
        Each version has its own caption, image order, framing, alt text and
        usage rights. Station and platform stay fixed once linked. Review and
        schedule each draft separately.
      </small>
      <div className="row">
        <button type="button" disabled={busy} onClick={cancel}>
          Back
        </button>
        <button
          className="primary"
          disabled={
            busy || !chosen.length || chosen.some((p) => !caption(p).trim())
          }
        >
          {busy
            ? "Saving…"
            : chosen.length === 1
              ? "Create draft"
              : chosen.length === 2
                ? "Create 2 drafts"
                : "Create drafts"}{" "}
          <ArrowRight />
        </button>
      </div>
    </form>
  );
}
