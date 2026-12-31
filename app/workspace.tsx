"use client";
import { useEffect, useRef, useState } from "react";
import {
  Bell,
  ChevronRight,
  Heart,
  MessageCircle,
  Repeat2,
  Send,
  TrainFront,
  Image as Photo,
  Globe2,
  X,
  Bookmark,
  ThumbsUp,
  Share2,
  CheckCircle2,
} from "lucide-react";
import { followUps } from "../lib/evidence";
import { indiaDay, reminder } from "../lib/calendar";
import { PhotoPreview } from "./image-review";
import { reviewFor, altDelivery } from "../lib/image-plan";
import { CaptionHint } from "./versions";
import { type Media, type Draft, type Item, type Desk } from "../lib/desk";

export function Mark({ logo }: { logo: string }) {
  return (
    <span className="mark">
      {logo ? <img src={logo} alt="ANRVS logo" /> : <TrainFront size={24} />}
    </span>
  );
}
export function useAppearance() {
  const [logo, setLogo] = useState("");
  const [dark, setDark] = useState(false);
  const [mini, setMini] = useState(false);
  useEffect(() => {
    try {
      const saved = localStorage.getItem("anrvs.logo") || "";
      if (/^data:image\/(png|jpeg|webp);base64,/.test(saved)) setLogo(saved);
      setMini(localStorage.getItem("anrvs.mini") === "yes");
      const night = localStorage.getItem("anrvs.theme") === "night";
      document.documentElement.dataset.theme = night ? "night" : "day";
      setDark(night);
    } catch {}
  }, []);
  function night() {
    const theme = dark ? "day" : "night";
    document.documentElement.dataset.theme = theme;
    setDark(!dark);
    try {
      localStorage.setItem("anrvs.theme", theme);
    } catch {}
  }
  function collapse() {
    setMini(!mini);
    try {
      localStorage.setItem("anrvs.mini", mini ? "no" : "yes");
    } catch {}
  }
  function changeLogo(value: string) {
    localStorage.setItem("anrvs.logo", value);
    setLogo(value);
  }
  return { logo, dark, mini, night, collapse, changeLogo };
}
export function Branding({
  logo,
  save,
}: {
  logo: string;
  save: (s: string) => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState("");
  async function choose(picture: File) {
    setProblem("");
    if (
      !["image/png", "image/jpeg", "image/webp"].includes(picture.type) ||
      picture.size > 512000
    ) {
      setProblem("Choose a PNG, JPG or WebP up to 500 KB.");
      return;
    }
    try {
      const reader = new FileReader();
      const src = await new Promise<string>((resolve, reject) => {
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(picture);
      });
      const img = new Image();
      img.src = src;
      await img.decode();
      save(src);
    } catch {
      setProblem(
        "Unable to save this image. Check the file and browser storage.",
      );
    }
  }
  return (
    <section className="panel branding">
      <h2>Samiti logo</h2>
      <div className="row">
        <Mark logo={logo} />
        <button onClick={() => file.current?.click()}>
          {logo ? "Replace logo" : "Choose logo"}
        </button>
        {logo && (
          <button
            onClick={() => {
              try {
                save("");
                setProblem("");
              } catch {
                setProblem("Browser storage is unavailable.");
              }
            }}
          >
            Remove
          </button>
        )}
      </div>
      <input
        ref={file}
        type="file"
        hidden
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => {
          const selected = e.target.files?.[0];
          if (selected) void choose(selected);
          e.target.value = "";
        }}
      />
      <p>
        PNG, JPG or WebP up to 500 KB. Saved only in this browser, including the
        sign-in screen.
      </p>
      {problem && <p role="alert">{problem}</p>}
    </section>
  );
}
export function Preview({
  draft: d,
  logo,
  images,
}: {
  draft: Draft;
  logo: string;
  images: Media[];
}) {
  const ig = d.platform === "Instagram" && d.kind === "Post";
  const fb = d.platform === "Facebook";
  return (
    <section className="preview" aria-label="Live preview">
      <div className="title">
        <b>Live preview</b>
        <small>
          {d.platform} · {d.kind}
        </small>
      </div>
      <div className="network">
        <div className="row">
          <Mark logo={logo} />
          <div>
            <strong>Ambedkar Nagar Railway Vikas Samiti</strong>
            <small>
              {d.platform === "X" ? "ANRVS · Draft" : d.platform + " · Draft"}{" "}
              {fb && <Globe2 size={12} />}
            </small>
          </div>
        </div>
        {images.length > 0 && (
          <div className="version-preview">
            {images.map((m,i) => {
              const review = reviewFor(m,d.mediaPlan);
              return <div key={m.id}>
                <PhotoPreview image={m} review={review}/>
                <small>Image {i+1} · Alt text · {review.alt}</small>
              </div>;
            })}
            <small>{altDelivery(d.platform)}</small>
          </div>
        )}
        {ig && !images.length && (
          <div className="media-slot">
            <Photo />
            Add an image for Instagram
          </div>
        )}
        {d.kind === "Reply" && (
          <blockquote>{d.incoming || "Original comment"}</blockquote>
        )}
        <div className="caption" dir="auto">
          {d.body || "Your text will appear here."}
        </div>
        <div className="gestures" aria-hidden="true">
          {fb ? (
            <>
              <ThumbsUp />
              <MessageCircle />
              <Share2 />
            </>
          ) : ig ? (
            <>
              <Heart />
              <MessageCircle />
              <Send />
              <Bookmark />
            </>
          ) : (
            <>
              <MessageCircle />
              <Repeat2 />
              <Heart />
              <Share2 />
            </>
          )}
        </div>
      </div>
      {d.kind === "Post" || d.platform === "X" ? (
        <CaptionHint
          platform={d.platform}
          body={d.body}
          photos={images.length}
        />
      ) : (
        <small>
          {Array.from(d.body).length.toLocaleString("en-IN")} characters
        </small>
      )}
      <p>
        Only the text is copied after approval. Add media or a source to the
        public post separately.
      </p>
    </section>
  );
}
export function Notifications({
  due,
  comments,
  now,
  desk,
  select,
}: {
  due: () => void;
  comments: () => void;
  desk: Desk;
  now: number;
  select: (i: Item) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { me, items } = desk;
  const alertFor = (i: Item) => (i.assignee === me.id ? reminder(i, now) : "");
  const tasks = items.filter((i) => !i.comment_blocked).filter(
    (i) =>
      alertFor(i) ||
      (i.author === me.id
        ? ["Changes", "Approved"].includes(i.state)
        : i.state === "In review" && ["Admin", "Reviewer"].includes(me.role)),
  );
  const today = indiaDay(now);
  const dueCount = followUps(desk.log).filter((e) => e.follow_up <= today).length;
  const count = tasks.length + desk.unreadComments + dueCount;
  return (
    <>
      <button
        className="tool bell"
        aria-label={"Notifications, " + count + " updates"}
        title="Notifications"
        onClick={() => dialog.current?.showModal()}
      >
        <Bell />
        {count > 0 && (
          <span>{count > 99 ? "99+" : count}</span>
        )}
      </button>
      <dialog className="alerts" ref={dialog} aria-label="Notifications">
        <div className="title">
          <h2>Needs your attention</h2>
          <button
            aria-label="Close notifications"
            onClick={() => dialog.current?.close()}
          >
            <X />
          </button>
        </div>
        <p>Based on the latest workspace refresh.</p>
        {dueCount > 0 && (
          <button className="line" onClick={() => { dialog.current?.close(); due(); }}>
            <span className="subject">
              {dueCount} station follow-up{dueCount === 1 ? "" : "s"} due
              <small>Overdue or due today · View station records</small>
            </span>
            <ChevronRight />
          </button>
        )}
        {desk.unreadComments > 0 && (
          <button className="line" onClick={() => {dialog.current?.close();comments()}}>
            <span className="subject">
              {desk.unreadComments} new Facebook {desk.unreadComments===1?"comment":"comments"}
              <small>Open the comments inbox</small>
            </span>
            <ChevronRight />
          </button>
        )}
        {tasks.map((i) => (
          <button
            className="line"
            key={i.id}
            onClick={() => {
              dialog.current?.close();
              select(i);
            }}
          >
            <span className="subject">
              {i.title}
              <small>
                {alertFor(i)
                  ? alertFor(i) +
                    " · " +
                    i.due?.replace("T", " ") +
                    " IST · " +
                    i.state
                  : i.state === "Changes"
                    ? "Revise your draft"
                    : i.state === "Approved"
                      ? "Ready to share"
                      : "Review requested"}{" "}
                · {i.writer} ·{" "}
                {desk.directory.find((s) => s.station === i.station)?.name ??
                  i.station}
              </small>
            </span>
            <ChevronRight />
          </button>
        ))}
        {!count && (
          <div className="empty">
            <CheckCircle2 />
            <h3>All caught up</h3>
            <p>No pending actions for your role.</p>
          </div>
        )}
      </dialog>
    </>
  );
}
export function Loading() {
  return (
    <main className="opening" role="status" aria-label="Opening Social Hub">
      <div />
      <div />
      <section>
        <div />
        <div />
        <div />
        <div />
      </section>
      <div />
    </main>
  );
}
