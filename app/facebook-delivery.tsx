"use client";

import { useState } from "react";
import { Send } from "lucide-react";
import type { Desk, Item } from "../lib/desk";

export function FacebookDelivery({
  desk,
  item,
  busy,
  send,
}: {
  desk: Desk;
  item: Item;
  busy: boolean;
  send: () => Promise<unknown>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [checked, setChecked] = useState(false);
  const fb = desk.facebook;
  if (item.facebook_delivery === "Unconfirmed")
    return (
      <p className="fb-warning" role="alert">
        Delivery unconfirmed. Do not send again. Check the original comment and
        record the public link if the Page already replied.
      </p>
    );
  if (
    desk.me.role !== "Admin" ||
    window.location.hostname !== "127.0.0.1" ||
    window.location.protocol !== "http:"
  )
    return null;
  if (
    !fb.ready ||
    fb.status !== "Verified" ||
    !fb.page_id ||
    item.facebook_comment?.split(":")[0] !== fb.page_id
  )
    return (
      <small>
        Verify the original Facebook Page under Social accounts to enable direct
        replies.
      </small>
    );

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
