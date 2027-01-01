"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  Download,
  ImagePlus,
  Images,
  PenLine,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { ImageReviewFields } from "./image-review";
import { altDelivery, reviewFor, reviewIssue, type ImagePlan } from "../lib/image-plan";
import type { Desk, Media, Draft } from "../lib/desk";

type Common = {
  remember: (image: Media) => void;
  desk: Desk;
  busy: boolean;
  error: string;
  clear: () => void;
  save: (data: Record<string, unknown>) => Promise<string | undefined>;
};
type Panel =
  | { kind: "browse" }
  | { kind: "upload"; file?: File }
  | { kind: "view" | "edit"; image: Media };
const url = (id: number, params = "") => "/api/hub?image=" + id + params;
const size = (n: number) =>
  n === 0
    ? "0 KB"
    : n < 1048576
      ? Math.max(1, Math.round(n / 1024)) + " KB"
      : (n / 1048576).toFixed(1) + " MB";
const stationName = (d: Desk, m: Media) =>
  d.directory.find((s) => s.station === m.station)?.name ?? "General";
const stamp = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
export function attached(d: Desk, ids: number[] = []) {
  return ids
    .map((id) => d.media.find((m) => m.id === id))
    .filter((m): m is Media => !!m);
}
function DownloadImage({ image }: { image: Media }) {
  return (
    <a className="asset-download" download href={url(image.id, "&download=1")}>
      <Download size={16} /> Download
    </a>
  );
}
function Gallery({
  desk,
  open,
  post,
}: {
  desk: Desk;
  open: (panel: Panel) => void;
  post?: Draft;
}) {
  const [query, setQuery] = useState(""),
    [station, setStation] = useState(""),
    [author, setAuthor] = useState(""),
    [usage, setUsage] = useState("");
  const [page, setPage] = useState(1);
  const [retry, refresh] = useState(0);
  const params = new URLSearchParams({ mediaPage: String(page), station, author, usage, q: query });
  if (post) {
    params.set("forPost", post.station);
    post.images?.forEach(id => params.append("exclude", String(id)));
  }
  const key = params.toString();
  type Result = { key: string; desk: Desk; rows: Media[]; total: number; page: number; size: number };
  const [result, setResult] = useState<Result>();
  const [failed, setFailed] = useState(false);
  const gallery = result?.key === key && result.desk === desk ? result : undefined;
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    const timer = setTimeout(async () => {
      try {
        const response = await fetch("/api/hub?" + key, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw Error();
        const data = await response.json();
        if (!controller.signal.aborted) setResult({ ...data, key, desk });
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }, 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [key, desk, retry]);
  return (
    <>
      <div className="asset-filters">
        <label className="search">
          <Search />
          <input
            type="search"
            aria-label="Search images"
            placeholder="Search images"
            maxLength={256}
            value={query}
            onChange={(e) => { setPage(1); setQuery(e.target.value); }}
          />
        </label>
        {!post && (
          <select
            aria-label="Media station"
            value={station}
            onChange={(e) => { setPage(1); setStation(e.target.value); }}
          >
            <option value="">All stations</option>
            <option value="*">General</option>
            {desk.directory.map((s) => (
              <option key={s.station} value={s.station}>
                {s.name}
              </option>
            ))}
          </select>
        )}
        <select
          aria-label="Uploaded by"
          value={author}
          onChange={(e) => { setPage(1); setAuthor(e.target.value); }}
        >
          <option value="">All uploaders</option>
          {desk.members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Image usage"
          value={usage}
          onChange={(e) => { setPage(1); setUsage(e.target.value); }}
        >
          <option value="">All images</option>
          <option value="used">In use</option>
          <option value="free">Unused</option>
        </select>
      </div>
      <div className="asset-grid">
        {gallery?.rows.map((m) => (
          <button
            type="button"
            className="asset-card"
            key={m.id}
            onClick={() => open({ kind: "view", image: m })}
          >
            <img loading="lazy" alt={m.alt} src={url(m.id, "&size=thumb")} />
            <span>
              <small>
                {stationName(desk, m)} · {m.used ? "In use" : "Unused"}
              </small>
              <strong>{m.caption || m.filename}</strong>
              {m.crop_of && <small>Crop of #{m.crop_of} · {m.width} × {m.height}</small>}
              <small>
                {m.writer} · {m.format.toUpperCase()} · {size(m.bytes)}
              </small>
            </span>
          </button>
        ))}
      </div>
      {!gallery && (failed ? <p role="alert">Could not load images. <button type="button"
        onClick={() => refresh(n => n + 1)}>Retry</button></p> : <p role="status">Loading images…</p>)}
      {gallery && gallery.total > 0 && (
        <div className="row list-pages" role="group" aria-label="Media pages">
          <button type="button" disabled={gallery.page === 1} onClick={() => setPage(gallery.page - 1)}>Previous</button>
          <small aria-live="polite">{(gallery.page - 1) * gallery.size + 1}–{Math.min(gallery.page * gallery.size, gallery.total)} of {gallery.total}</small>
          <button type="button" disabled={gallery.page * gallery.size >= gallery.total} onClick={() => setPage(gallery.page + 1)}>Next</button>
        </div>
      )}
      {gallery && !gallery.total && (
        <div className="empty">
          <Images />
          <h3>
            {desk.mediaStats.total
              ? "No matching images"
              : "Your media library is empty"}
          </h3>
          <p>
            {post
              ? "Choose an image from this station or General, or upload a new image."
              : desk.mediaStats.total
                ? "Try a different search or filter."
                : "Uploaded images will appear here."}
          </p>
        </div>
      )}
    </>
  );
}

function FileForm({
  initial,
  image,
  post,
  desk,
  busy,
  onSave,
}: {
  initial?: File;
  image?: Media;
  post?: Draft;
  desk: Desk;
  busy: boolean;
  onSave: (data: Record<string, unknown>) => void;
}) {
  const limit = desk.hosted ? 4 : 10;
  const [file, setFile] = useState(initial);
  const [preview, setPreview] = useState("");
  const [warning, warn] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const valid =
    !!file &&
    file.size > 0 &&
    file.size <= limit * 1024 * 1024 &&
    ["image/jpeg", "image/png", "image/webp"].includes(file.type);
  useEffect(() => {
    if (!file || !valid) {
      setPreview("");
      return;
    }
    const src = URL.createObjectURL(file);
    setPreview(src);
    return () => URL.revokeObjectURL(src);
  }, [file, valid]);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    e.stopPropagation();
    const form = new FormData(e.currentTarget);
    if (image)
      onSave({
        action: "editImage",
        ...Object.fromEntries(form),
        station: form.get("station") || null,
        revision: image.revision,
        mediaId: image.id,
      });
    else if (file && valid) {
      form.set("image", file);
      onSave({ action: "uploadImage", form });
    }
  }
  return (
    <form onSubmit={submit}>
      {!image && (
        <>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            aria-label="Image file"
            hidden
            ref={input}
            onChange={(e) => {
              warn("");
              setFile(e.target.files?.[0]);
            }}
          />
          <button
            className="drop-zone"
            type="button"
            disabled={busy}
            onClick={() => input.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (e.dataTransfer.files.length !== 1) {
                warn("Choose one image at a time.");
                setFile(undefined);
                return;
              }
              warn("");
              setFile(e.dataTransfer.files[0]);
            }}
          >
            {preview ? <img alt="Selected file" src={preview} /> : <Upload />}
            {file
              ? file.name + " · " + size(file.size)
              : "Drop an image here or browse"}
            <small>JPG, PNG or WebP · Up to {limit} MiB and 32 MP</small>
          </button>
          {(warning || (file && !valid)) && (
            <p role="alert">
              {warning || "Choose a valid JPEG, PNG or WebP image up to " + limit + " MiB."}
            </p>
          )}
        </>
      )}
      {image && (
        <img
          className="asset-small"
          alt={image.alt}
          src={url(image.id, "&size=thumb")}
        />
      )}
      <label>
        Station
        <select
          name="station"
          defaultValue={image?.station ?? post?.station ?? ""}
        >
          <option value="">General · All stations</option>
          {desk.directory
            .filter((s) => !post || s.station === post.station)
            .map((s) => (
              <option key={s.station} value={s.station}>
                {s.name}
              </option>
            ))}
        </select>
      </label>
      <label>
        Caption (optional)
        <input
          name="caption"
          maxLength={500}
          defaultValue={image?.caption}
          placeholder="A short label for your team"
        />
      </label>
      <label>
        Alt text
        <textarea
          name="alt"
          required
          rows={2}
          maxLength={500}
          defaultValue={image?.alt}
          placeholder="Describe what is visible in the image"
        />
      </label>
      {!image && (
        <small>
          Only the optimized copy is stored. Keep the original file. Check for
          personal details before uploading.
        </small>
      )}
      <button className="primary" disabled={busy || (!image && !valid)}>
        {busy
          ? "Saving…"
          : image
            ? "Save details"
            : post
              ? "Upload and attach"
              : "Save image"}
      </button>
    </form>
  );
}

function MediaDialog({
  props,
  initial,
  post,
  close,
  choose,
}: {
  props: Common;
  initial: Panel;
  post?: Draft;
  close: () => void;
  choose: (id: number, station: string | null) => void;
}) {
  const { desk, busy, error, save, clear } = props;
  const ref = useRef<HTMLDialogElement>(null);
  const [panel, set] = useState(initial);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const image = "image" in panel ? panel.image : null;
  const linked = image
    ? desk.items.filter((i) => i.images?.includes(image.id))
    : [];
  const label =
    panel.kind === "browse"
      ? "Choose image"
      : panel.kind === "upload"
        ? "Upload image"
        : panel.kind === "edit"
          ? "Edit image details"
          : "Image details";
  function open(p: Panel) {
    clear();
    set(p);
    ref.current?.scrollTo(0, 0);
  }
  async function change(data: Record<string, unknown>) {
    const result = await save(data);
    if (!result) return;
    if (post && data.action === "uploadImage")
      choose(Number(result), post.station);
    close();
  }
  return createPortal(
    <dialog
      ref={ref}
      aria-label={label}
      className={
        "station-form media-dialog " +
        (panel.kind === "browse" ? "asset-browser" : "")
      }
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="title">
        <h2>{label}</h2>
        <button
          type="button"
          disabled={busy}
          onClick={close}
          aria-label="Close media"
        >
          <X />
        </button>
      </div>
      {post && panel.kind !== "browse" && (
        <button
          type="button"
          disabled={busy}
          className="text"
          onClick={() => open({ kind: "browse" })}
        >
          <ArrowLeft />
          Library
        </button>
      )}
      {panel.kind === "browse" ? (
        <>
          <div className="asset-head">
            <p>Images for this station and General</p>
            <button
              className="primary"
              onClick={() => open({ kind: "upload" })}
            >
              <Upload />
              Upload image
            </button>
          </div>
          <Gallery desk={desk} open={open} post={post} />
        </>
      ) : panel.kind === "view" && image ? (
        <>
          <a href={url(image.id)} target="_blank" rel="noreferrer">
            <img className="asset-full" src={url(image.id)} alt={image.alt} />
          </a>
          <div className="asset-info">
            <strong>{image.filename}</strong>
            <small>
              {stationName(desk, image)} · {image.width} × {image.height} ·{" "}
              {size(image.bytes)}
            </small>
            <small>
              Uploaded by {image.writer} · {stamp(image.uploaded)} IST
            </small>
            {image.crop_of && <small>Crop of <a href={url(image.crop_of)} target="_blank" rel="noreferrer">image #{image.crop_of}</a></small>}
            {image.hasCrops && <small>Original protected by a saved crop.</small>}
            {image.caption && <p>{image.caption}</p>}
            <p>
              <b>Alt text</b> · {image.alt}
            </p>
            {linked.length > 0 && (
              <details>
                <summary>
                  Protected · Used in {linked.length}{" "}
                  {linked.length === 1 ? "post" : "posts"}
                </summary>
                {linked.map((i) => (
                  <small key={i.id}>
                    {i.title} · {i.platform} · {i.state}
                  </small>
                ))}
              </details>
            )}
            <div className="asset-head">
              <DownloadImage image={image} />
              {desk.me.role !== "Viewer" && (
                <button
                  className="primary"
                  type="button"
                  onClick={() => {
                    props.remember(image);
                    choose(image.id, image.station);
                    close();
                  }}
                >
                  {post ? "Attach image" : "Use in post"}
                </button>
              )}
            </div>
            {!post &&
              !linked.length && !image.hasCrops &&
              desk.me.role !== "Viewer" &&
              (desk.me.role === "Admin" || desk.me.id === image.uploader) && (
                <div className="asset-head">
                  <button
                    disabled={busy}
                    onClick={() => open({ kind: "edit", image })}
                  >
                    <PenLine />
                    Edit details
                  </button>
                  {desk.me.role === "Admin" && (
                    <button
                      disabled={busy}
                      className="remove-asset"
                      onClick={() => {
                        if (
                          confirm(
                            "Permanently delete " +
                              image.filename +
                              " from the team library?",
                          )
                        )
                          void change({
                            action: "deleteImage",
                            mediaId: image.id,
                            revision: image.revision,
                          });
                      }}
                    >
                      <Trash2 />
                      Delete image
                    </button>
                  )}
                </div>
              )}
          </div>
        </>
      ) : (
        <FileForm
          image={image ?? undefined}
          initial={panel.kind === "upload" ? panel.file : undefined}
          post={post}
          desk={desk}
          busy={busy}
          onSave={change}
        />
      )}
      {error && <p role="alert">{error}</p>}
    </dialog>,
    document.body,
  );
}

export function MediaLibrary({
  create,
  ...props
}: Common & { create: (id: number, station: string | null) => void }) {
  const { desk, clear } = props;
  const [panel, set] = useState<Panel | null>(null);
  const [drag, highlight] = useState(false);
  const [warning, warn] = useState("");
  function open(p: Panel | null) {
    set(p);
    clear();
    warn("");
  }
  return (
    <section
      className={"panel library" + (drag ? " dragging" : "")}
      onDragOver={(e) => {
        e.preventDefault();
        highlight(true);
      }}
      onDragLeave={() => highlight(false)}
      onDrop={(e) => {
        e.preventDefault();
        highlight(false);
        if (desk.me.role === "Viewer") return;
        if (e.dataTransfer.files.length !== 1) {
          warn("Drop one image at a time.");
          return;
        }
        open({ kind: "upload", file: e.dataTransfer.files[0] });
      }}
    >
      <div className="asset-head">
        <div>
          <h2>Team images · {desk.mediaStats.total}</h2>
          <p>
            {size(desk.mediaStats.bytes)} in optimized
            images
            {desk.me.role !== "Viewer" ? " · Drop an image here to upload" : ""}
          </p>
        </div>
        {desk.me.role !== "Viewer" && (
          <button className="primary" onClick={() => open({ kind: "upload" })}>
            <Upload />
            Upload image
          </button>
        )}
      </div>
      {warning && <p role="alert">{warning}</p>}
      <Gallery desk={desk} open={open} />
      {panel && (
        <MediaDialog
          props={props}
          initial={panel}
          close={() => open(null)}
          choose={create}
        />
      )}
    </section>
  );
}
export function Attachments({
  post,
  update,
  review,
  ...props
}: Common & { post: Draft; update: (images: number[]) => void; review: (mediaPlan: ImagePlan) => void }) {
  const [open, set] = useState(false);
  const ids = post.images ?? [];
  const images = attached(props.desk, ids);
  return (
    <div className="attachments">
      <div className="asset-head">
        <strong>Images · {ids.length}/4</strong>
        {ids.length < 4 && (
          <button
            type="button"
            className="text"
            disabled={props.busy}
            onClick={() => {
              props.clear();
              set(true);
            }}
          >
            <ImagePlus />
            Add image
          </button>
        )}
      </div>
      <ImageReviewFields images={images} plan={post.mediaPlan} platform={post.platform}
        body={post.body} busy={props.busy} update={review} order={update} detach />
      {ids.length !== images.length && (
        <button type="button" onClick={() => update(images.map((m) => m.id))}>
          Remove unavailable images
        </button>
      )}
      {open && (
        <MediaDialog
          props={props}
          initial={{ kind: "browse" }}
          post={post}
          close={() => {
            props.clear();
            set(false);
          }}
          choose={(id) => update([...ids, id])}
        />
      )}
    </div>
  );
}
export function PostImages({ images,post }: { images: Media[]; post: Draft }) {
  if (!images.length) return null;
  return (
    <>
      <small>{altDelivery(post.platform)}</small>
      {images.map((m,i) => {
        const value=reviewFor(m,post.mediaPlan);
        const issue=reviewIssue(value,post.body);
        return <div key={m.id} className="review-image">
          <strong>Image {i+1} · {m.width} × {m.height} px {m.crop_of ? "· Crop of #"+m.crop_of : ""}</strong>
          <a href={url(m.id)} target="_blank" rel="noreferrer">
            <img className="asset-full" alt={value.alt} src={url(m.id)} />
          </a>
          <small>Alt text · <span dir="auto">{value.alt}</span></small>
          <small>Rights · {value.rights}{value.credit && " · Credit: " + value.credit}</small>
          {issue && <small className="photo-warning">{issue}</small>}
          <DownloadImage image={m} />
        </div>;
      })}
    </>
  );
}
