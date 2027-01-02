"use client";
import { SourcePicker, SourceWork, SourceHistory } from "./source-review";
import { sourceQueue } from "../lib/source-review";
import { inScope, reviewerLabel, scopes } from "../lib/editorial";
import { ReviewerField, SetupNotice, Templates, TemplatePicker } from "./editorial";
import { usePager } from "./pager";
import { useEffect, useState } from "react";
import {
  Mark,
  Branding,
  Preview,
  Notifications,
  Loading,
  useAppearance,
} from "./workspace";
import { newPlatformPlan, planFor, reviewIssue, reviewFor } from "../lib/image-plan";
import { attached, MediaLibrary, Attachments, PostImages } from "./media";
import { Calendar, PlanDialog, PlanSummary, type Planner } from "./calendar";
import { Stations } from "./stations";
import { Versions, VersionEditor, CaptionHint } from "./versions";
import { CaptionHelp } from "./cloud-tools";
import { Assistant, DraftChecks } from "./assistant";
import { ReplyChecks, ReplyHelp } from "./reply-guide";
import { adaptCaption } from "../lib/assistant";
import { indiaDay } from "../lib/calendar";
import { FacebookDelivery } from "./facebook-delivery";
import { Analytics } from "./analytics";
import { Today } from "./today";
import type { Target } from "../lib/today";
import { SocialReport } from "./social-view";
import { Comments } from "./comments";
import { Accounts } from "./accounts";
import { Team } from "./team";
import {
  ChartColumn,
  TrainFront,
  Images,
  CalendarDays,
  PanelLeftClose,
  PanelLeftOpen,
  Sun,
  Moon,
  SlidersHorizontal,
  Undo2,
  LayoutDashboard,
  Files,
  MessagesSquare,
  ListChecks,
  Users,
  History,
  Plus,
  RefreshCw,
  LogOut,
  ArrowRight,
  ArrowUpRight,
  Check,
  Copy,
  PenLine,
  ChevronRight,
  X,
  Menu,
  NotebookPen,
  Send,
  Lightbulb,
  CheckCircle2,
  Link2,
  MessageCircle,
  Search,
} from "lucide-react";
import {
  canReopenPost,
  canReopenFacebookReply,
  facebookCommentLink,
  platforms,
  categories,
  idea,
  changeStation,
  type Desk,
  type Item,
  type Draft,
} from "../lib/desk";

const pages = [
  "Overview",
  "Posts",
  "Replies",
  "Review queue",
  "Team",
  "Activity",
  "Stations",
  "Calendar",
  "Media library",
  "Assistant",
  "Social accounts",
  "Analytics",
  "Comments",
];
const icons = [
  LayoutDashboard,
  Files,
  MessagesSquare,
  ListChecks,
  Users,
  History,
  TrainFront,
  CalendarDays,
  Images,
  Lightbulb,
  Link2,
  ChartColumn,
  MessageCircle,
];
const states = ["Draft", "In review", "Changes", "Approved", "Shared"];
const counts = ["Drafts", "In review", "Changes", "Approved", "Shared"];
const ist = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
const blank = (reply = false): Draft => ({
  kind: reply ? "Reply" : "Post",
  title: "",
  incoming: "",
  body: "",
  station: "Tanda",
  platform: "Facebook",
  category: reply ? "Feedback" : "Demand",
  source: "",
});
function tag(s: string) {
  return <span className={"tag t" + states.indexOf(s)}>{s}</span>;
}
async function request(data?: Record<string, unknown>, suffix = "") {
  const res = await fetch(
    "/api/hub" + suffix,
    data?.form instanceof FormData
      ? { method: "POST", body: data.form }
      : data
        ? {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data),
          }
        : { cache: "no-store" },
  );
  const value = await res.json();
  if (res.status === 401 && data?.action !== "login" && data?.action !== "join")
    return data ? { signedOut: true } : null;
  if (!res.ok) throw Error(value.error || "Request failed");
  return value;
}
export default function Home() {
  const { logo, dark, mini, night, collapse, changeLogo } = useAppearance();
  const brand = (
    <div className="brand">
      <Mark logo={logo} />
      <div>
        Social Hub<small>ANRVS</small>
      </div>
    </div>
  );
  const [channel, setChannel] = useState(""),
    [author, setAuthor] = useState(""),
    [category, setCategory] = useState(""),
    [advanced, setAdvanced] = useState(false);
  const [toast, setToast] = useState("");
  const [all, setAll] = useState(false);
  const paginateItems = usePager();
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 3000);
    return () => clearTimeout(t);
  }, [toast]);
  const [planner, setPlanner] = useState<Planner | null>(null);
  const [focus, setFocus] = useState<{ day: string } | null>(null);
  const [openDue, setOpenDue] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  function showPlan(p: Planner) {
    setError("");
    setPlanner(p);
  }
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = setInterval(tick, 30000);
    let midnight: ReturnType<typeof setTimeout>;
    function scheduleMidnight() {
      const tomorrow = Date.parse(indiaDay(Date.now()) + "T00:00:00+05:30") + 86400000;
      midnight = setTimeout(() => {
        tick();
        scheduleMidnight();
      }, Math.max(1, tomorrow - Date.now()));
    }
    scheduleMidnight();
    window.addEventListener("focus", tick);
    return () => {
      clearInterval(timer);
      clearTimeout(midnight);
      window.removeEventListener("focus", tick);
    };
  }, []);
  const today = new Date(now).toLocaleDateString("en-IN", {
    weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Kolkata",
  });
  const [destination, setDestination] = useState<Target>();
  function fromToday(t: Target) {
    if (t.kind === "review") {
      setItem(t.item);
      return;
    }
    go(t.kind === "comment" ? 12 : 6);
    setDestination(t);
  }
  const [reviewScope, setReviewScope] = useState(scopes[0]);
  function clearFilters() {
    setReviewScope(scopes[0]);
    setChannel("");
    setAuthor("");
    setCategory("");
    setStation("");
    setFilter("");
    setQuery("");
    setAll(false);
  }

  const [desk, setDesk] = useState<Desk | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState(""),
    [join, setJoin] = useState(false),
    [page, setPage] = useState(0),
    [menu, setMenu] = useState(false);
  const [filter, setFilter] = useState(""),
    [station, setStation] = useState(""),
    [query, setQuery] = useState("");
  const [adapting, setAdapting] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null),
    [item, setItem] = useState<Item | null>(null);
  const [recover, setRecover] = useState(false);
  const [savedCode, setSavedCode] = useState("");
  const [inviteId, setInviteId] = useState(0);
  const [code, setCode] = useState(""),
    [copied, setCopied] = useState(false);
  function close() {
    setAdapting(false);
    setPlanner(null);
    setDraft(null);
    setItem(null);
    setError("");
    setCopied(false);
  }
  function go(i: number, f = "") {
    close();
    setNotice("");
    clearFilters();
    setAdvanced(false);
    setToast("");
    setDestination(undefined);
    setPage(i);
    setOpenDue(0);
    setFocus(null);
    setFilter(f);
    setStation("");
    setMenu(false);
    setQuery("");
    setCode("");
    setSavedCode("");
    window.scrollTo(0, 0);
  }
  async function load(uploaded?: number) {
    const ids = [...(draft?.images ?? [])];
    if (uploaded) ids.push(uploaded);
    const suffix = ids.length ? "?" + ids.map(id => "keepImage=" + id).join("&") : "";
    const d = (await request(undefined, suffix)) as Desk | null;
    if (!d) go(0);
    else {
      const keys = new Set(d.directory.map((s) => s.station));
      setStation((key) => (keys.has(key) ? key : ""));
    }
    setDesk(d);
    return d;
  }
  useEffect(() => {
    load()
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);
  async function act(
    data?: Record<string, unknown>,
  ): Promise<string | undefined> {
    if (busy) return;
    setBusy(true);
    setToast("");
    setNotice("");
    setError("");
    try {
      const result = data ? await request(data) : null;
      if (result?.recovered) {
        setDesk(null);
        setJoin(false);
        setRecover(false);
        go(0);
        setSavedCode(result.recoveryCode);
        return;
      }
      if (result?.recoveryCode) {
        setSavedCode(result.recoveryCode);
        setCopied(false);
        return;
      }
      if (data?.action === "logout" || result?.signedOut) {
        setDesk(null);
        setJoin(false);
        go(0);
        if (result?.signedOut)
          setNotice(
            result?.passwordChanged
              ? "Password changed. Sign in with your new password."
              : "Session ended. Please sign in again.",
          );
        return;
      }
      const d = await load(result?.mediaId);
      if (d && result?.mediaId) {
        setToast(
          data?.action === "uploadImage"
            ? "Image uploaded"
            : data?.action === "editImage"
              ? "Image details saved"
              : "Image deleted",
        );
        return String(result.mediaId);
      }
      close();
      if (!d) return;
      if (data?.action === "planPost" && page === 7)
        setFocus({ day: String(data.day) });
      if (result?.connectionError) setError(result.connectionError);
      if (result?.message) setNotice(result.message);
      const confirmations: Record<string, string> = {
        planPost: "Post planned",
        unplanPost: "Plan removed",
        addCampaign: "Campaign created",
        editCampaign: "Campaign updated",
        addStation: "Station added",
        editStation: "Station updated",
        deleteStation: "Station deleted",
        addTopic: "Record added",
        editTopic: "Update saved",
        create: "Draft saved",
        createVersions:
          result?.ids?.length === 2
            ? "Two drafts created"
            : "Platform draft created",
        edit: "Changes saved",
        reopenPost: "Back in Draft. Edit and submit for a new review.",
        reopenReply: "Back in Draft. Edit and submit for a new review.",
        submit: "Sent for review",
        assignReviewer: "Reviewer saved",
        approve: "Approved",
        return: "Changes requested",
        shared: "Public link saved",
      };
      if (!data) setToast("Workspace refreshed");
      else if (confirmations[String(data.action)])
        setToast(confirmations[String(data.action)]);

      if (result?.code) {
        setCode(result.code);
        setInviteId(result.inviteId);
      } else if (!d?.invites.some((i) => i.invite_id === inviteId)) setCode("");
      if (result?.id && d)
        setItem(d.items.find((i) => i.id === result.id) || null);
      return result?.stationKey;
    } catch (e) {
      const message = e instanceof Error ? e.message : "Please retry.";
      if (data?.action === "facebookComments" || data?.action === "facebookCheckReply") return message;
      setError(data?.action === "facebookSchedulePost" || data?.action === "facebookCancelSchedule"
        ? message + " Refresh Calendar to verify the schedule."
        : data?.action === "facebookSendReply" || data?.action === "facebookPublishPost"
        ? message + " Refresh the item and check Facebook before any further action."
        : message);
    } finally {
      setBusy(false);
    }
  }
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("Select and copy the text manually.");
    }
  }
  const alert = error ? (
    <p role="alert">{error}</p>
  ) : notice ? (
    <p className="notice" role="status">
      {notice}
    </p>
  ) : null;
  if (loading) return <Loading />;
  if (savedCode)
    return (
      <main className="gate">
        <section className="backup-panel">
          <h2>
            {desk
              ? "Save your recovery code"
              : "Password reset. Save your new code"}
          </h2>
          <p>
            This code is shown once and replaces the previous code. Store it
            privately, separate from your password. Do not share screenshots.
          </p>
          <code>{savedCode}</code>
          {alert}
          <button onClick={() => copy(savedCode)}>
            <Copy />
            {copied ? "Copied" : "Copy recovery code"}
          </button>
          <button
            className="primary"
            disabled={busy}
            onClick={() => {
              setSavedCode("");
              setCopied(false);
              setError("");
              if (desk) void act();
              else setNotice("Sign in with your new password.");
            }}
          >
            I saved my code
          </button>
        </section>
      </main>
    );
  if (!desk)
    return (
      <main className="gate">
        <section>
          <div className="intro">
            {brand}
            <div>
              <small>AMBEDKAR NAGAR</small>
              <h1>Railway Vikas Samiti</h1>
              <p>
                Plan station campaigns and review community replies together.
              </p>
            </div>
          </div>
          <form
            key={recover ? "recover" : join ? "join" : "login"}
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              if (recover && data.get("confirm") !== data.get("password")) {
                setError("The new passwords do not match.");
                return;
              }
              data.delete("confirm");
              act({
                action: recover ? "recover" : join ? "join" : "login",
                ...Object.fromEntries(data),
              });
            }}
          >
            <h2>
              {recover
                ? "Reset password"
                : join
                  ? "Join the team"
                  : "Team sign in"}
            </h2>
            {recover && (
              <>
                <p>
                  Use the single-use code you saved under Team. This will sign
                  you out everywhere.
                </p>
                <label>
                  Saved recovery code
                  <input
                    name="recovery"
                    type="password"
                    autoComplete="off"
                    required
                    maxLength={128}
                  />
                </label>
              </>
            )}
            {join && (
              <label>
                Invitation code
                <input required name="code" autoComplete="off" />
              </label>
            )}
            <label>
              Username
              <input
                required
                name="name"
                autoComplete="username"
                pattern="[a-zA-Z0-9_\-]{3,36}"
                title="3–36 letters, numbers, hyphens or underscores"
              />
            </label>
            <label>
              {recover ? "New password" : "Password"}
              <input
                required
                name="password"
                minLength={12}
                maxLength={128}
                type="password"
                autoComplete={
                  recover || join ? "new-password" : "current-password"
                }
                placeholder={recover || join ? "At least 12 characters" : ""}
              />
            </label>
            {recover && (
              <label>
                Confirm new password
                <input
                  required
                  type="password"
                  name="confirm"
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={128}
                />
              </label>
            )}
            {alert}
            <button className="primary" disabled={busy}>
              {recover ? "Reset password" : join ? "Create account" : "Sign in"}
              <ArrowRight />
            </button>
            <button
              type="button"
              className="text"
              onClick={() => {
                setJoin(!recover && !join);
                setRecover(false);
                setError("");
                setNotice("");
              }}
            >
              {recover || join ? "Back to sign in" : "Use an invitation code"}
            </button>
            {!join && !recover && (
              <button
                type="button"
                disabled={busy}
                className="text"
                onClick={() => {
                  setRecover(true);
                  setError("");
                  setNotice("");
                }}
              >
                Forgot password?
              </button>
            )}
          </form>
        </section>
      </main>
    );
  const { me, items, events, directory } = desk;
  const sourceTasks = sourceQueue(desk);
  const stations = directory.map((s) => s.station);
  const directoryByKey = new Map(directory.map((s) => [s.station, s]));
  const label = (key: string) => directoryByKey.get(key)?.name ?? key;
  const stationOptions = directory.map((s) => (
    <option key={s.station} value={s.station}>
      {s.name} · {s.code}
    </option>
  ));
  const write = me.role !== "Viewer",
    review = ["Reviewer", "Admin"].includes(me.role);
  const visible = items.filter(
    (i) =>
      (page !== 1 || i.kind === "Post") &&
      (page !== 2 || i.kind === "Reply") &&
      (page !== 3 || (i.state === "In review" && inScope(desk, i, reviewScope))) &&
      (!filter || i.state === filter) &&
      (!station || i.station === station) &&
      (!channel || i.platform === channel) &&
      (!author || String(i.author) === author) &&
      (!category || category === i.category) &&
      [
        i.title,
        i.body,
        i.incoming,
        i.writer,
        i.platform,
        label(i.station),
        directoryByKey.get(i.station)?.code,
        directoryByKey.get(i.station)?.hindi,
        i.category,
      ]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const compactList =
    page === 0 &&
    !all &&
    !filter &&
    !station &&
    !query &&
    !channel &&
    !author &&
    !category;
  const itemPage = paginateItems(visible,
    [page, all, filter, station, query, channel, author, category, reviewScope], 20, "Workspace");
  const show = compactList ? visible.slice(0, 6) : itemPage.rows;
  const own = item?.author === me.id,
    edit = write && own && ["Draft", "Changes"].includes(item!.state);
  const change = (action: string, extra = {}) =>
    act({ action, id: item?.id, revision: item?.revision, ...extra });
  const patch = (d: Partial<Draft>) => {
    const next = { ...draft!, ...d };
    if (d.station && draft && d.station !== draft.station) next.sourceRef = null;
    if (d.platform && draft && d.platform !== draft.platform)
      next.mediaPlan = newPlatformPlan(attached(desk, next.images), next.mediaPlan);
    if (d.images && next.mediaPlan)
      next.mediaPlan = Object.fromEntries(Object.entries(next.mediaPlan).filter(([id])=>d.images!.includes(Number(id))));
    setDraft(next);
  };
  const mediaWarning = item?.kind === "Post" && attached(desk,item.images)
    .some(m => reviewIssue(reviewFor(m,item.mediaPlan),item.body));
  const mediaProps = {
    remember: (image: Desk["media"][number]) => setDesk(d => d && ({
      ...d, media: [...d.media.filter(m => m.id !== image.id), image],
    })),
    desk,
    busy,
    error,
    save: act,
    clear: () => setError(""),
  };
  const open = !!(item || draft);
  const recent = (
    <>
      {events.length === 0 ? (
        <p>No team activity yet.</p>
      ) : (
        events.slice(0, page === 0 ? 4 : 50).map((e) => (
          <div className="entry" key={e.id}>
            <span className="avatar">{e.name[0].toUpperCase()}</span>
            <div>
              <b>{e.name}</b> {e.action}{" "}
              {e.title && <strong>· {e.title}</strong>}
              <small>{ist(e.happened)} IST</small>
            </div>
          </div>
        ))
      )}
    </>
  );
  return (
    <div className={mini ? "shell mini" : "shell"}>
      {toast && (
        <div className="toast" role="status">
          <CheckCircle2 />
          {toast}
        </div>
      )}
      <aside inert={open} className={menu ? "open" : ""}>
        {brand}
        <p>
          Ambedkar Nagar Railway
          <br />
          Vikas Samiti
        </p>
        <button
          className="collapse"
          title={mini ? "Expand sidebar" : "Collapse sidebar"}
          aria-label={mini ? "Expand sidebar" : "Collapse sidebar"}
          onClick={collapse}
        >
          {mini ? <PanelLeftOpen /> : <PanelLeftClose />}
          <span>Collapse</span>
        </button>
        <nav>
          {pages.map((p, i) => {
            const Icon = icons[i];
            return (
              <button
                key={p}
                title={p}
                aria-label={p}
                aria-current={page === i ? "page" : undefined}
                className={page === i ? "active" : ""}
                onClick={() => go(i)}
              >
                <Icon />
                <span>{p}</span>
                {i === 12 && desk.unreadComments > 0 && <em>{desk.unreadComments > 99 ? "99+" : desk.unreadComments}</em>}
                {i === 3 && (
                  <em>{items.filter((t) => t.state === "In review").length + sourceTasks.length}</em>
                )}
              </button>
            );
          })}
        </nav>
        <footer>
          <span className="avatar">{me.name[0].toUpperCase()}</span>
          <div>
            {me.name}
            <small>{me.role}</small>
          </div>
          <button
            aria-label="Sign out"
            onClick={() => act({ action: "logout" })}
          >
            <LogOut />
          </button>
        </footer>
      </aside>
      {menu && (
        <button
          className="veil"
          aria-label="Close navigation"
          onClick={() => setMenu(false)}
        />
      )}
      <main className="work" inert={open || menu}>
        <header>
          <button
            className="mobile"
            aria-label="Menu"
            onClick={() => setMenu(true)}
          >
            <Menu />
          </button>
          <div className="page-title">
            <h1>{pages[page]}</h1>
            <small>{today}</small>
          </div>
          <button
            className="tool theme"
            aria-label={dark ? "Light mode" : "Dark mode"}
            title={dark ? "Light mode" : "Dark mode"}
            onClick={night}
          >
            {dark ? <Sun /> : <Moon />}
          </button>
          <Notifications due={() => { go(6); setOpenDue(Date.now()); }} comments={() => go(12)} desk={desk} select={setItem} now={now} />

          <button
            className="refresh tool"
            aria-label="Refresh"
            disabled={busy}
            onClick={() => act()}
          >
            <RefreshCw />
          </button>
          {write &&
            page !== 4 &&
            page !== 6 &&
            page !== 7 &&
            page !== 8 &&
            page !== 12 &&
            page !== 11 &&
            page !== 10 && (
              <button
                className="primary"
                aria-label={page === 2 ? "New reply" : "New post"}
                onClick={() => setDraft(blank(page === 2))}
              >
                <Plus />
                <span>{page === 2 ? "New reply" : "New post"}</span>
              </button>
            )}
        </header>
        {desk.hosted && (
          <p className="preview-notice" role="status">
            Hosted workspace · Changes save to Neon · {desk.facebook.ready ? "Facebook reads enabled" : "Facebook reads off"} · Manual publishing only
          </p>
        )}
        {desk.preview && (
          <p className="preview-notice" role="status">
            Local preview · Facebook requests and scheduler off · Local changes still save
          </p>
        )}
        {!open && alert}
        {page === 0 && (
          <>
            {me.role === "Admin" && <SocialReport desk={desk} now={now} go={go} />}
            <Today
              key={me.id}
              desk={desk}
              day={indiaDay(now)}
              open={fromToday}
              compose={setDraft}
            />
            <div className="stats">
              {counts.map((s, i) => {
                const Icon = [
                    NotebookPen,
                    ListChecks,
                    Undo2,
                    CheckCircle2,
                    Send,
                  ][i],
                  f = states[i];
                return (
                  <button
                    className={filter === f ? "selected" : ""}
                    key={s}
                    onClick={() => go(0, filter === f ? "" : f)}
                  >
                    <Icon />
                    <div>
                      <span>{s}</span>
                      <b>{items.filter((t) => t.state === f).length}</b>
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        )}
        {page < 4 ? (
          <div className={page === 0 ? "grid" : ""}>
            <section className="panel">
              <div className="title">
                <h2>
                  {page === 0
                    ? filter || "Recent work"
                    : page === 3
                      ? "Awaiting a decision"
                      : page === 1
                        ? "Post library"
                        : "Comment replies"}
                </h2>
                {page === 0 && write && (
                  <button
                    className="text"
                    onClick={() => setDraft(blank(true))}
                  >
                    <MessageCircle /> Draft reply
                  </button>
                )}
              </div>
              {page === 3 && <SourceWork desk={desk} tasks={sourceTasks} busy={busy}
                open={setItem} save={act} record={r => fromToday({ kind: "station", station: r.station, topic: r.topic })} />}
              {(page === 2 || page === 3) && !desk.editorialReady && review && <SetupNotice />}
              {page === 2 && desk.editorialReady && review &&
                <Templates templates={desk.templates ?? []} busy={busy} save={act} />}
              {page === 3 && desk.editorialReady && <div className="ed-row" role="group" aria-label="Review assignments">
                {scopes.map(s => <button key={s} aria-pressed={reviewScope === s}
                  onClick={() => setReviewScope(s)}>{s}</button>)}
              </div>}
              <div className="controls">
                <label className="search">
                  <Search />
                  <input
                    type="search"
                    aria-label="Search"
                    placeholder="Search work"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </label>
                <select
                  aria-label="Station filter"
                  value={station}
                  onChange={(e) => setStation(e.target.value)}
                >
                  <option value="">All stations</option>
                  {stationOptions}
                </select>
                {page !== 3 && (
                  <select
                    aria-label="Status filter"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  >
                    <option value="">All statuses</option>
                    {states.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                )}
                <button
                  aria-label="More filters"
                  className="filters-btn"
                  title="More filters"
                  aria-expanded={advanced}
                  onClick={() => setAdvanced(!advanced)}
                >
                  <SlidersHorizontal />
                  {[channel, author, category].filter(Boolean).length || null}
                </button>
              </div>
              {advanced && (
                <div className="refine">
                  <select
                    aria-label="Platform filter"
                    value={channel}
                    onChange={(e) => setChannel(e.target.value)}
                  >
                    <option value="">All platforms</option>
                    {platforms.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                  <select
                    aria-label="Author filter"
                    value={author}
                    onChange={(e) => setAuthor(e.target.value)}
                  >
                    <option value="">All writers</option>
                    {desk.members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Category filter"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                  >
                    <option value="">All categories</option>
                    {categories.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </div>
              )}
              {(filter ||
                station ||
                query ||
                channel ||
                author ||
                category) && (
                <div className="result-line">
                  <small>{visible.length} matching</small>
                  <button className="text" onClick={clearFilters}>
                    Clear filters
                  </button>
                </div>
              )}
              {show.map((t) => (
                <button className="line" key={t.id} onClick={() => setItem(t)}>
                  <span className={"platform " + t.platform}>
                    {t.platform === "Facebook"
                      ? "f"
                      : t.platform === "X"
                        ? "𝕏"
                        : "◎"}
                  </span>
                  <span className="subject">
                    {t.title}
                    <small>
                      {t.kind} · {label(t.station)} · {t.writer}
                      {desk.editorialReady && t.state === "In review" && " · Reviewer · " + reviewerLabel(desk, t)}
                      {t.schedule_status === "Scheduled" && " · Scheduled " + t.schedule_at?.replace("T"," ") + " IST"}
                    </small>
                  </span>
                  {tag(t.state)}
                  <ChevronRight />
                </button>
              ))}
              {!compactList && itemPage.controls}
              {compactList && visible.length > show.length && (
                <button className="text show-all" onClick={() => setAll(true)}>
                  View all {visible.length} items <ChevronRight />
                </button>
              )}
              {!show.length && (
                <div className="empty">
                  <Files />
                  <h3>
                    {items.length
                      ? "No matching items"
                      : "Your workspace is ready"}
                  </h3>
                  <p>
                    {items.length
                      ? "Try another filter or refresh."
                      : "Posts and replies will appear here."}
                  </p>
                </div>
              )}
            </section>
            {page === 0 && (
              <section className="panel">
                <div className="title">
                  <h2>Team activity</h2>
                  <button
                    aria-label="All activity"
                    className="text"
                    onClick={() => go(5)}
                  >
                    <ArrowUpRight />
                  </button>
                </div>
                {recent}
              </section>
            )}
          </div>
        ) : page === 12 ? (
          <Comments
            key={desk.facebook.page_id || "none"}
            initialComment={destination?.kind === "comment" ? destination.key : undefined}
            desk={desk}
            busy={busy}
            open={setItem}
            compose={setDraft}
            reload={load}
            accounts={() => go(10)}
            save={act}
          />
        ) : page === 11 ? (
          <>
          {me.role === "Admin" && <SocialReport desk={desk} now={now} go={go} details />}
          <Analytics
            now={now}
            compose={setDraft}
            calendar={(day) => {
              go(7);
              setFocus({ day });
            }}
            desk={desk}
            busy={busy}
            accounts={() => go(10)}
            classify={(post, label) => act({
              action: "facebookClassify",
              pageId: desk.facebook.page_id,
              revision: desk.facebook.revision,
              post,
              label,
            })}
            refresh={() => act({
              action: "facebookAnalytics",
              pageId: desk.facebook.page_id,
              revision: desk.facebook.revision,
            })}
          />
          </>
        ) : page === 10 ? (
          <Accounts
            comments={() => go(12)}
            key={desk.facebook.revision}
            compose={setDraft}
            open={setItem}
            desk={desk}
            busy={busy}
            find={async (token, pageId) => {
              const response = await request({
                action: pageId === undefined ? "facebookFind" : "facebookFindById",
                pageId,
                token: desk.hosted ? undefined : token,
              });
              if (response.signedOut) {
                setDesk(null);
                go(0);
                return [];
              }
              return response.pages;
            }}
            save={act}
          />
        ) : page === 9 ? (
          <Assistant
            desk={desk}
            now={now}
            compose={setDraft}
            open={setItem}
            reply={(station, platform) =>
              setDraft({ ...blank(true), station, platform })
            }
          />
        ) : page === 8 ? (
          <MediaLibrary
            {...mediaProps}
            create={(id, station) =>
              setDraft({
                ...blank(),
                station: station ?? directory[0].station,
                images: [id],
              })
            }
          />
        ) : page === 7 ? (
          <Calendar
            desk={desk}
            now={now}
            focus={focus}
            show={showPlan}
            select={setItem}
            create={(station, platform) =>
              setDraft({ ...blank(), station, platform })
            }
          />
        ) : page === 6 ? (
          <Stations
            key={openDue}
            today={indiaDay(now)}
            showDue={!!openDue}
            showImport={destination?.kind === "tracker"}
            initialRecord={destination?.kind === "station" ? destination : undefined}
            desk={desk}
            busy={busy}
            save={act}
            error={error}
            clearError={() => setError("")}
            compose={setDraft}
            select={setItem}
          />
        ) : page === 4 ? (
          <>
            {" "}
            <Team
              desk={desk}
              busy={busy}
              act={async (data) => {
                await act(data);
              }}
              code={code}
              inviteId={inviteId}
              copy={copy}
              copied={copied}
            />
            {me.role === "Admin" && <Branding logo={logo} save={changeLogo} />}
          </>
        ) : (
          <section className="panel">
            <h2>Latest 50 actions</h2>
            {recent}
          </section>
        )}
        <p className="foot">
          <Link2 /> {desk.hosted || desk.preview ? "Manual sharing only" : "Only confirmed Facebook schedules publish automatically"} · All times in IST.
        </p>
      </main>
      {planner && (
        <PlanDialog
          model={planner}
          desk={desk}
          save={act}
          busy={busy}
          error={error}
          close={() => {
            setPlanner(null);
            setError("");
          }}
        />
      )}
      {open && (
        <div className="overlay">
          <section
            key={String(item?.id) + "-" + adapting + "-" + !!draft}
            className={draft ? "dialog studio" : "dialog"}
            role="dialog"
            aria-modal="true"
            aria-label="Content details"
          >
            <div className="title">
              <h2>
                {adapting
                  ? "Create versions"
                  : draft
                    ? item
                      ? "Edit draft"
                      : "New " + draft.kind.toLowerCase()
                    : item?.kind + " details"}
              </h2>
              <button
                aria-label="Close"
                disabled={busy}
                onClick={() => {
                  if (
                    (!draft && !adapting) ||
                    confirm("Close without saving changes?")
                  )
                    close();
                }}
              >
                <X />
              </button>
            </div>
            {adapting && item ? (
              <VersionEditor
                item={item}
                desk={desk}
                busy={busy}
                cancel={() => {
                  setAdapting(false);
                  setError("");
                }}
                save={(targets) => change("createVersions", { targets })}
              />
            ) : draft ? (
              <div className="studio-grid">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    change(item ? "edit" : "create", { draft: draft.kind === "Post"
                      ? { ...draft, mediaPlan: planFor(attached(desk,draft.images),draft.mediaPlan) }
                      : draft });
                  }}
                >
                  <div className="pair">
                    <label>
                      Station
                      <select
                        disabled={!!item?.version_group}
                        required
                        value={draft.station}
                        onChange={(e) => {
                          const station = e.target.value;
                          if (draft.facebook_comment && !draft.station) {
                            patch({ station });
                            return;
                          }
                          if (
                            attached(desk, draft.images).some(
                              (m) => m.station && m.station !== station,
                            )
                          ) {
                            if (
                              confirm(
                                "Detach station-specific images and keep the text for " +
                                  label(station) +
                                  "? Check the text before saving.",
                              )
                            ) {
                              patch({
                                station,
                                images: attached(desk, draft.images)
                                  .filter(
                                    (m) => !m.station || m.station === station,
                                  )
                                  .map((m) => m.id),
                              });
                            }
                            return;
                          }
                          const nextDraft = changeStation(
                            draft,
                            station,
                            directory,
                          );
                          if (nextDraft) setDraft({ ...nextDraft, sourceRef: null });
                          else if (
                            confirm(
                              "Keep your text and change the station to " +
                                label(station) +
                                "? Check the wording and source before saving.",
                            )
                          )
                            patch({ station });
                        }}
                      >
                        {draft.facebook_comment && !draft.station && (
                          <option value="" disabled>Choose the relevant station</option>
                        )}
                        {stationOptions}
                      </select>
                    </label>
                    <label>
                      Platform
                      <select
                        disabled={!!item?.version_group || !!draft.facebook_comment}
                        value={draft.platform}
                        onChange={(e) => {
                          const p = e.target.value,
                            idx = stations.indexOf(
                              draft.station as (typeof stations)[number],
                            );
                          const caption = adaptCaption(
                            draft,
                            desk,
                            indiaDay(now),
                            p,
                          );
                          if (caption) {
                            patch({ platform: p, body: caption });
                            return;
                          }
                          patch(
                            draft.kind === "Post" &&
                              draft.body ===
                                idea(idx, draft.platform, directory).body
                              ? {
                                  body: idea(idx, p, directory).body,
                                  platform: p,
                                }
                              : { platform: p },
                          );
                        }}
                      >
                        {platforms.map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                  {item?.version_group && (
                    <small>
                      Linked versions keep their station and platform.
                    </small>
                  )}
                  <label>
                    Internal title
                    <input
                      value={draft.title}
                      maxLength={140}
                      required
                      placeholder="e.g. Tanda passenger service"
                      onChange={(e) => patch({ title: e.target.value })}
                    />
                  </label>
                  {draft.kind === "Reply" && (
                    <>
                      <label>
                        Original comment
                        <textarea
                          required
                          rows={3}
                          maxLength={3000}
                          readOnly={!!draft.facebook_comment}
                          value={draft.incoming}
                          placeholder="Paste a comment without personal information"
                          onChange={(e) => patch({ incoming: e.target.value })}
                        />
                      </label>
                      <ReplyHelp
                        busy={busy}
                        desk={desk}
                        id={item?.id}
                        draft={draft}
                        apply={(body, ref, source) => patch(ref && desk.sourceReady
                          ? { body, sourceRef: ref, source: desk.log.find(e =>
                              e.topic === ref.topic && e.revision === ref.revision)?.source ?? source ?? "" } : { body })}
                      />
                    </>
                  )}
                  {draft.kind==="Post" && desk.hosted && desk.replyAssistance==="gemini" &&
                    <CaptionHelp key={JSON.stringify([draft.station,draft.platform])} draft={draft} busy={busy}
                      apply={body=>patch({body})} />}
                  {draft.kind === "Reply" && <TemplatePicker templates={desk.templates ?? []}
                    current={draft.body} apply={body => patch({ body })} />}
                  <label>
                    {draft.kind} text
                    <textarea
                      lang="hi"
                      dir="auto"
                      required
                      rows={5}
                      value={draft.body}
                      maxLength={5000}
                      onChange={(e) => patch({ body: e.target.value })}
                    />
                  </label>
                  <label>
                    Category
                    <select
                      value={draft.category}
                      onChange={(e) => patch({ category: e.target.value })}
                    >
                      {categories.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </label>
                  {desk.sourceReady && <SourcePicker desk={desk} draft={draft} patch={patch} />}
                  <label>
                    Source link{" "}
                    {draft.category === "Official update"
                      ? "· required before review"
                      : "· optional"}
                    <input
                      type="url"
                      value={draft.source}
                      placeholder="https://"
                      onChange={(e) => patch({ source: e.target.value })}
                    />
                  </label>
                  {draft.kind === "Post" && (
                    <Attachments
                      {...mediaProps}
                      post={draft}
                      review={(mediaPlan) => patch({ mediaPlan })}
                      update={(images) => patch({ images })}
                    />
                  )}
                  {draft.kind === "Reply" && (
                    <ReplyChecks desk={desk} draft={draft} id={item?.id} />
                  )}
                  <DraftChecks desk={desk} draft={draft} id={item?.id} />
                  <button className="primary" disabled={busy}>
                    Save draft
                  </button>
                </form>
                <Preview
                  draft={draft}
                  logo={logo}
                  images={attached(desk, draft.images)}
                />
              </div>
            ) : (
              item && (
                <div className="details">
                  {tag(item.state)}
                  <h2>{item.title}</h2>
                  <p>
                    {label(item.station)} · {item.platform} · {item.writer} ·{" "}
                    {item.category}
                  </p>
                  {item.facebook_comment && (
                    <a href={facebookCommentLink(item.facebook_comment)} target="_blank" rel="noreferrer">
                      Check original comment on Facebook ↗
                    </a>
                  )}
                  {item.incoming && <blockquote>{item.incoming}</blockquote>}
                  <div className="body" dir="auto">
                    {item.body}
                  </div>
                  <PostImages post={item} images={attached(desk, item.images)} />
                  {item.state !== "Shared" && (
                    <DraftChecks desk={desk} draft={item} id={item.id} />
                  )}
                  {item.kind === "Post" &&
                    (item.platform === "X" ||
                      (item.platform === "Instagram" &&
                        !item.images?.length)) && (
                      <CaptionHint
                        platform={item.platform}
                        body={item.body}
                        photos={item.images?.length ?? 0}
                      />
                    )}
                  {desk.sourceReady && <SourceHistory key={item.id} item={item} desk={desk} busy={busy} save={act} open={setItem} />}
                  {item.source && (
                    <a
                      href={item.source}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Source · {new URL(item.source).hostname} ↗
                    </a>
                  )}
                  <Versions
                    item={item}
                    desk={desk}
                    busy={busy}
                    start={() => {
                      setError("");
                      setAdapting(true);
                    }}
                    open={(version) => {
                      close();
                      setItem(version);
                    }}
                  />
                  <PlanSummary
                    desk={desk}
                    item={item}
                    now={now}
                    show={showPlan}
                  />
                  {item.schedule_status && (
                    <section className="fb-delivery">
                      <strong>
                        Facebook schedule · {item.schedule_status}
                      </strong>
                      <small>
                        {item.schedule_at?.replace("T", " ")} IST ·{" "}
                        {item.schedule_admin} · Page {item.schedule_page}
                      </small>
                      {item.schedule_note && (
                        <small>{item.schedule_note}</small>
                      )}
                      {item.schedule_status === "Scheduled" && !desk.preview && (
                        <small>
                          Keep START.cmd running and the PC online. Refresh to
                          check delivery. Cancel scheduling before editing the
                          post.
                        </small>
                      )}
                    </section>
                  )}
                  {item.note && <p>Reviewer feedback — {item.note}</p>}
                  {item.comment_blocked && (
                    <p className="fb-warning">Reply paused. Check moderation and hidden comments in Comments before continuing.</p>
                  )}
                  {edit && !item.comment_blocked && (
                    <div className="row">
                      <button onClick={() => setDraft(item)}>
                        <PenLine /> Edit
                      </button>
                      {item.state === "Draft" && (
                        <button
                          className="primary"
                          disabled={busy || !!mediaWarning}
                          onClick={() => change("submit")}
                        >
                          Submit for review
                        </button>
                      )}
                    </div>
                  )}
                  {item.state === "In review" && desk.editorialReady && review &&
                    <ReviewerField desk={desk} item={item} key={item.id + "-" + item.revision} busy={busy}
                      save={reviewer => change("assignReviewer", { reviewer })} />}
                  {item.state === "In review" &&
                    (review && !own && (!item.reviewer_id || item.reviewer_id === me.id) ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const fields = new FormData(e.currentTarget);
                          change(
                            (e.nativeEvent as SubmitEvent).submitter?.id ===
                              "approve"
                              ? "approve"
                              : "return",
                            {
                              note: fields.get("note"),
                              verified: fields.has("verified"),
                            },
                          );
                        }}
                      >
                        {item.category === "Official update" && (
                          <label className="row">
                            <input type="checkbox" name="verified" /> I checked
                            the source, date and wording.
                          </label>
                        )}
                        <label>
                          Feedback for changes
                          <input name="note" maxLength={600} />
                        </label>
                        <div className="row">
                          <button disabled={busy}>Request changes</button>
                          <button
                            id="approve"
                            className="primary"
                            disabled={busy || !!mediaWarning}
                          >
                            <Check /> Approve
                          </button>
                        </div>
                      </form>
                    ) : (
                      <p>Waiting for another reviewer or admin.</p>
                    ))}
                  {item.state === "Approved" && write && (!item.comment_blocked || item.facebook_delivery === "Unconfirmed") && (
                    <>
                      {(canReopenFacebookReply(item, me) || canReopenPost(item, me)) && (
                        <button
                          disabled={busy}
                          onClick={() => {
                            if (confirm(
                              `Return this ${item.kind.toLowerCase()} to Draft? This withdraws approval. Another reviewer must approve it again before publishing.`,
                            ))
                              void change(item.kind === "Post" ? "reopenPost" : "reopenReply");
                          }}
                        >
                          <PenLine /> Reopen for editing
                        </button>
                      )}
                      {!item.comment_blocked && (item.facebook_comment || (item.kind === "Post" && item.platform === "Facebook")) && (
                        <FacebookDelivery
                          key={[
                            item.id,
                            item.revision,
                            desk.facebook.revision,
                          ].join(":")}
                          desk={desk}
                          item={item}
                          busy={busy}
                          cancel={() =>
                            change("facebookCancelSchedule", {
                              confirmed: true,
                            })
                          }
                          send={(at) =>
                            change(
                              at
                                ? "facebookSchedulePost"
                                : item.kind === "Post"
                                  ? "facebookPublishPost"
                                  : "facebookSendReply",
                              {
                                ...(at ? { at } : {}),
                                ...(item.kind === "Post"
                                  ? { images: item.images ?? [] }
                                  : {}),
                                pageId: desk.facebook.page_id,
                                pageRevision: desk.facebook.revision,
                                confirmed: true,
                              },
                            )
                          }
                        />
                      )}
                      {item.schedule_status !== "Scheduled" && item.facebook_delivery !== "Unconfirmed" && (
                      <button disabled={busy} onClick={() => copy(item.body)}>
                        <Copy />
                        {copied ? "Copied" : "Copy approved text"}
                      </button>
                      )}
                      {item.schedule_status !== "Scheduled" && (review || own) && (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            change("shared", {
                              link: new FormData(e.currentTarget).get("link"),
                            });
                          }}
                        >
                          <label>
                            {item.facebook_delivery === "Unconfirmed"
                              ? `If already published, record the actual ${item.kind.toLowerCase()} link`
                              : "After publishing manually, paste the public link"}
                            <input
                              type="url"
                              required
                              name="link"
                              placeholder={item.platform === "X" ? "https://x.com/handle/status/123" : "https://"}
                            />
                            {item.platform === "X" && <small>Verify the account and live post in X. Tracking parameters will be removed.</small>}
                          </label>
                          <button disabled={busy}>Record shared link</button>
                        </form>
                      )}
                    </>
                  )}
                  {item.facebook_delivery === "Sent" && (
                    <small>Facebook confirmed this {item.kind.toLowerCase()} · ID {item.facebook_post_id ?? item.facebook_reply_id}</small>
                  )}
                  {item.permalink && (
                    <a
                      href={item.permalink}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Open shared link ↗
                    </a>
                  )}
                </div>
              )
            )}
            {alert}
          </section>
        </div>
      )}
    </div>
  );
}
