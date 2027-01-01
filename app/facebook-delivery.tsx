"use client";

import { useState } from "react";
import { Send } from "lucide-react";
import { attached } from "./media";
import type { Desk, Item } from "../lib/desk";

export function FacebookDelivery({
  desk,
  item,
  busy,
  send,
  cancel,
}: {
  desk: Desk;
  item: Item;
  busy: boolean;
  send: (at?: string) => Promise<unknown>;
  cancel: () => Promise<unknown>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [checked, setChecked] = useState(false);
  const active = item.schedule_status === "Scheduled";
  const [later, setLater] = useState(active);
  const [at, setAt] = useState(item.due || "");
  const fb = desk.facebook;
  const post = item.kind === "Post";
  const [loaded, setLoaded] = useState<number[]>([]);
  const [failed, setFailed] = useState(false);
  if (item.facebook_delivery === "Unconfirmed")
    return (
      <p className="fb-warning" role="alert">
        Delivery unconfirmed. Do not send again. Check{" "}
        {post ? "the Page" : "the original comment"} and record the public link
        if already published.
      </p>
    );
  if (
    desk.me.role !== "Admin" ||
    window.location.hostname !== "127.0.0.1" ||
    window.location.protocol !== "http:"
  )
    return null;
  if (desk.preview)
    return <small>Local preview · Facebook delivery and schedule changes are off.</small>;
  const stop = active && (
    <button
      className="disconnect"
      disabled={busy}
      onClick={() => {
        if (
          confirm(
            "Cancel automatic publishing? The calendar reminder will stay.",
          )
        )
          void cancel();
      }}
    >
      Cancel schedule
    </button>
  );
  if (
    !fb.ready ||
    fb.status !== "Verified" ||
    !fb.page_id ||
    (!post && item.facebook_comment?.split(":")[0] !== fb.page_id)
  )
    return (
      <small>
        {stop} Verify the original Facebook Page under Social accounts to enable
        direct {post ? "posts" : "replies"}.
      </small>
    );

  if (post) {
    const images = attached(desk, item.images);
    const ready =
      !failed &&
      loaded.length === (item.images?.length ?? 0) &&
      images.length === loaded.length &&
      fb.post_grant === true;
    function reset() {
      setConfirming(false);
      setChecked(false);
      setLoaded([]);
      setFailed(false);
    }
    return (
      <section className="fb-delivery" aria-label="Facebook post preview">
        <strong>Public post as {fb.name}</strong>
        <small>
          Page ID {fb.page_id} ·{" "}
          {images.length === 0
            ? "Text only"
            : images.length === 1
              ? "1 photo"
              : images.length + " photos"}
        </small>
        {fb.post_grant !== true && (
          <small className="fb-warning">
            {stop} Preview only. Reconnect by Page ID with pages_manage_posts
            under Social accounts to enable publishing.
          </small>
        )}
        {item.facebook_delivery === "Rejected" && (
          <small className="fb-warning">
            Meta rejected the last attempt. Check the Page and permissions
            before retrying.
          </small>
        )}
        {!confirming ? (
          <div className="row">
            {!active && (
              <button
                className="primary"
                disabled={busy}
                onClick={() => {
                  setLater(false);
                  setConfirming(true);
                }}
              >
                Preview Facebook post
              </button>
            )}
            {fb.post_grant && fb.scheduler && (
              <button
                disabled={busy}
                onClick={() => {
                  setLater(true);
                  setConfirming(true);
                }}
              >
                {active ? "Edit schedule" : "Schedule Facebook post"}
              </button>
            )}
            {fb.post_grant && stop}
            {fb.post_grant && !fb.scheduler && (
              <small>Run START.cmd for scheduled publishing.</small>
            )}
          </div>
        ) : (
          <>
            <div className="fb-publish-card">
              <p dir="auto">{item.body}</p>
              {images.length > 0 && (
                <ol className="fb-publish-photos">
                  {images.map((m, i) => (
                    <li key={m.id}>
                      <img
                        src={"/api/hub?image=" + m.id + "&size=thumb"}
                        alt={item.mediaPlan?.[m.id]?.alt ?? m.alt}
                        onLoad={() =>
                          setLoaded((ids) =>
                            ids.includes(m.id) ? ids : [...ids, m.id],
                          )
                        }
                        onError={() => setFailed(true)}
                      />
                      <small>Photo {i + 1}</small>
                    </li>
                  ))}
                </ol>
              )}
            </div>
            <small>
              Only the approved caption and attached images will be sent. The
              title, source field, library notes and alt text stay in the Hub.
              {images.some((m) => m.format === "webp") &&
                " WebP photos are converted to PNG."}
            </small>
            {later && (
              <>
                <label className="fb-time">
                  Publish date and time (IST)
                  <input
                    type="datetime-local"
                    required
                    value={at}
                    disabled={busy}
                    onChange={(e) => {
                      setAt(e.target.value);
                      setChecked(false);
                    }}
                  />
                </label>
                <small>
                  Choose 1 minute to 90 days ahead. This also updates the
                  calendar reminder. Keep START.cmd running and the PC awake and
                  online. The Hub skips posts more than five minutes late.
                </small>
                {active && (
                  <small className="fb-warning">
                    The existing schedule stays active until the change is
                    saved.
                  </small>
                )}
              </>
            )}
            {!later && item.due && (
              <small className="fb-warning">
                Planned for {item.due.replace("T", " ")} IST. This will publish
                now.
              </small>
            )}
            {(failed || images.length !== (item.images?.length ?? 0)) && (
              <small role="alert">
                Photo preview unavailable. Cancel and refresh.
              </small>
            )}
            {fb.post_grant && (
              <label>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={busy || !ready || (later && !at)}
                  onChange={(event) => setChecked(event.target.checked)}
                />
                <span>
                  I checked the Page for duplicates and reviewed the content.{" "}
                  {later
                    ? "Authorize automatic public posting" +
                      (at
                        ? " on " + at.replace("T", " ") + " IST."
                        : " at the selected time.")
                    : "Publish this post publicly now."}
                </span>
              </label>
            )}
            <div className="row">
              <button disabled={busy} onClick={reset}>
                Cancel
              </button>
              {fb.post_grant && (
                <button
                  className="primary"
                  disabled={busy || !ready || !checked || (later && !at)}
                  onClick={async () => {
                    setChecked(false);
                    await send(later ? at : undefined);
                    reset();
                  }}
                >
                  <Send size={16} />{" "}
                  {later
                    ? busy
                      ? "Saving…"
                      : active
                        ? "Save new time"
                        : "Confirm schedule"
                    : busy
                      ? "Publishing…"
                      : "Publish now on Facebook"}
                </button>
              )}
            </div>
          </>
        )}
      </section>
    );
  }

  return (
    <section className="fb-delivery" aria-label="Direct Facebook reply">
      <strong>Public reply as {fb.name}</strong>
      <small>Page ID {fb.page_id} · Only the approved text will be sent.</small>
      {item.facebook_delivery === "Rejected" && (
        <small className="fb-warning">
          Meta rejected the last attempt. Check Page permissions and the
          original before retrying.
        </small>
      )}
      {!confirming ? (
        <button
          className="primary"
          disabled={busy}
          onClick={() => setConfirming(true)}
        >
          <Send size={16} /> Reply on Facebook
        </button>
      ) : (
        <>
          <p dir="auto">{item.body}</p>
          <label>
            <input
              type="checkbox"
              checked={checked}
              disabled={busy}
              onChange={(event) => setChecked(event.target.checked)}
            />
            <span>
              I checked the original on Facebook. The Page has not replied and
              this text is ready to publish publicly.
            </span>
          </label>
          <div className="row">
            <button
              disabled={busy}
              onClick={() => {
                setConfirming(false);
                setChecked(false);
              }}
            >
              Cancel
            </button>
            <button
              className="primary"
              disabled={busy || !checked}
              onClick={async () => {
                setChecked(false);
                setConfirming(false);
                await send();
              }}
            >
              Publish public reply
            </button>
          </div>
        </>
      )}
    </section>
  );
}
