"use client";
import { CampaignFields, CampaignSummary } from "./editorial";
import { useEffect, useRef, useState } from "react";
import {
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Flag,
  PenLine,
  Plus,
  X,
} from "lucide-react";
import { platforms, type Desk, type Item, type Campaign } from "../lib/desk";
import {
  canPlan,
  datesFor,
  dayLabel,
  indiaDay,
  manager,
  moveMonth,
  plusDays,
  reminder,
} from "../lib/calendar";

export type Planner =
  | { type: "campaign"; campaign?: Campaign }
  | { type: "post"; day: string; item?: Item; campaign?: number };
type Common = { desk: Desk; now: number; show: (p: Planner) => void };
function memberName(desk: Desk, id: number | null) {
  const m = desk.members.find((m) => m.id === id);
  return m?.active && m.role !== "Viewer" ? m.name : "Reassign";
}
function station(desk: Desk, i: Item) {
  return desk.directory.find((s) => s.station === i.station)?.name;
}
function campaignName(desk: Desk, i: Item) {
  return desk.campaigns.find((c) => c.id === i.campaign)?.name;
}
export function PlanSummary({
  item,
  desk,
  now,
  show,
}: Common & { item: Item }) {
  if (item.kind !== "Post") return null;
  const due = item.due;
  if (!due && !canPlan(desk.me, item)) return null;
  return (
    <div className="plan-summary">
      {due && (
        <div>
          <strong>
            {dayLabel(due.slice(0, 10))} · {due.slice(11)} IST
          </strong>
          <small>
            {[
              memberName(desk, item.assignee),
              campaignName(desk, item),
              reminder(item, now),
            ]
              .filter(Boolean)
              .join(" · ")}
          </small>
        </div>
      )}
      {canPlan(desk.me, item) && (
        <button
          type="button"
          onClick={() => show({ type: "post", day: indiaDay(now), item })}
        >
          <CalendarPlus />
          {due ? "Edit plan" : "Plan post"}
        </button>
      )}
    </div>
  );
}
export function PlanDialog({
  desk,
  model,
  close,
  save,
  busy,
  error,
}: {
  desk: Desk;
  model: Planner;
  close: () => void;
  save: (data: Record<string, unknown>) => void;
  busy: boolean;
  error: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const camp = model.type === "campaign" ? model.campaign : undefined;
  const choices = desk.items.filter((i) => !i.due && canPlan(desk.me, i));
  const existing = model.type === "post" ? model.item : undefined;
  const [selected, setSelected] = useState(existing?.id ?? choices[0]?.id);
  const item = existing ?? choices.find((i) => i.id === selected);
  const available = desk.members.filter(
    (m) =>
      m.active &&
      m.role !== "Viewer" &&
      (manager(desk.me) || m.id === desk.me.id),
  );
  const [campaign, setCampaign] = useState(
    existing?.campaign ??
      (model.type === "post" ? model.campaign : undefined) ??
      0,
  );
  const chosen = desk.campaigns.find((c) => c.id === campaign);
  const heading =
    model.type === "campaign"
      ? camp
        ? "Edit campaign"
        : "New campaign"
      : existing?.due
        ? "Edit plan"
        : "Plan post";
  const today = indiaDay(Date.now());
  return (
    <dialog
      className="station-form plan-dialog"
      aria-label={heading}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="title">
        <h2>{heading}</h2>
        <button disabled={busy} onClick={close} aria-label="Close planner">
          <X />
        </button>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          const values = Object.fromEntries(form);
          delete values.stations;
          delete values.topics;
          if (model.type === "campaign")
            save({
              ...values,
              links: desk.editorialReady ? {
                stations: form.getAll("stations"), topics: form.getAll("topics"),
              } : undefined,
              action: camp ? "editCampaign" : "addCampaign",
              id: camp?.id,
              revision: camp?.revision,
            });
          else if (item)
            save({
              ...values,
              action: "planPost",
              id: item.id,
              revision: item.revision,
              assignee: Number(values.assignee),
              campaign: campaign || null,
            });
        }}
      >
        {model.type === "campaign" ? (
          <>
            <label>
              Campaign name
              <input
                name="name"
                required
                maxLength={100}
                defaultValue={camp?.name}
                placeholder="Tanda passenger service"
              />
            </label>
            <CampaignFields desk={desk} campaign={camp} />
            <label>
              Goal
              <textarea
                name="goal"
                rows={3}
                maxLength={500}
                defaultValue={camp?.goal}
                placeholder="What should the team achieve?"
              />
            </label>
            <div className="pair">
              <label>
                Start date
                <input
                  type="date"
                  name="starts"
                  required
                  defaultValue={camp?.starts ?? today}
                />
              </label>
              <label>
                End date
                <input
                  type="date"
                  name="ends"
                  required
                  defaultValue={camp?.ends ?? plusDays(today, 29)}
                />
              </label>
            </div>
          </>
        ) : item ? (
          <>
            {existing ? (
              <strong>{item.title}</strong>
            ) : (
              <label>
                Saved post
                <select
                  value={selected}
                  onChange={(e) => setSelected(Number(e.target.value))}
                >
                  {choices.map((i) => (
                    <option key={i.id} value={i.id}>
                      #{i.id} · {i.title} · {i.platform}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <p>
              {station(desk, item)} · {item.platform} · {item.state} ·{" "}
              {item.writer}
            </p>
            <div className="pair">
              <label>
                Posting date
                <input
                  type="date"
                  name="day"
                  required
                  defaultValue={item.due?.slice(0, 10) ?? model.day}
                />
              </label>
              <label>
                Time (IST)
                <input
                  type="time"
                  name="time"
                  required
                  defaultValue={item.due?.slice(11) ?? "10:00"}
                />
              </label>
            </div>
            <label>
              Campaign
              <select
                value={campaign}
                onChange={(e) => setCampaign(Number(e.target.value))}
              >
                <option value={0}>No campaign</option>
                {desk.campaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              {chosen && (
                <small>
                  {dayLabel(chosen.starts)} – {dayLabel(chosen.ends)}
                </small>
              )}
            </label>
            <label>
              Assigned to
              <select
                key={item.id}
                required
                name="assignee"
                defaultValue={
                  [item.assignee, item.author, desk.me.id].find((id) =>
                    available.some((m) => m.id === id),
                  ) ?? desk.me.id
                }
              >
                {available.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} · {m.role}
                  </option>
                ))}
              </select>
            </label>
            <p>
              Saving a plan sets a reminder only. An admin can schedule
              publishing separately from an approved Facebook post.
            </p>
          </>
        ) : (
          <p>
            No unplanned posts available. Save a new post first or open an
            existing plan to change it.
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        {(model.type === "campaign" || item) && (
          <button className="primary" disabled={busy}>
            {model.type === "campaign" ? "Save campaign" : "Save plan"}
          </button>
        )}
        {existing?.due && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (
                confirm(
                  "Remove this plan? The post and its review status will be kept.",
                )
              )
                save({
                  action: "unplanPost",
                  id: existing.id,
                  revision: existing.revision,
                });
            }}
          >
            Remove plan
          </button>
        )}
      </form>
    </dialog>
  );
}
export function Calendar({
  desk,
  now,
  show,
  select,
  create,
  focus,
}: Common & {
  focus: { day: string } | null;
  select: (item: Item) => void;
  create: (station: string, platform: string) => void;
}) {
  const { items, directory, campaigns, me } = desk;
  const today = indiaDay(now);
  const [day, pick] = useState(today),
    [week, setWeek] = useState(false);
  const [place, setPlace] = useState(""),
    [channel, setChannel] = useState(""),
    [owner, setOwner] = useState(""),
    [campaign, setCampaign] = useState("");
  const [view, setView] = useState("Day");
  useEffect(() => {
    if (focus) {
      pick(focus.day);
      setView("Day");
      setCampaign("");
      setPlace("");
      setChannel("");
      setOwner("");
    }
  }, [focus]);
  useEffect(() => {
    if (place && !directory.some((s) => s.station === place)) setPlace("");
  }, [directory, place]);
  const days = datesFor(day, week);
  const write = me.role !== "Viewer";
  const plans = items
    .filter((i) => i.due)
    .sort((a, b) => a.due!.localeCompare(b.due!));
  const filtered = plans.filter(
    (i) =>
      (!place || i.station === place) &&
      (!channel || i.platform === channel) &&
      (!owner || String(i.assignee) === owner) &&
      (!campaign || String(i.campaign) === campaign),
  );
  const shown = filtered.filter((i) =>
    view === "Day"
      ? i.due!.startsWith(day)
      : view === "All"
        ? true
        : reminder(i, now) === view,
  );
  const move = (n: number) => {
    pick(week ? plusDays(day, 7 * n) : moveMonth(day, n));
    setView("Day");
  };
  const title = week
    ? dayLabel(days[0]) + " – " + dayLabel(days[6])
    : new Date(day).toLocaleDateString("en-GB", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      });
  const queued = items
    .filter((i) => i.schedule_status === "Scheduled")
    .sort((a, b) => a.schedule_at!.localeCompare(b.schedule_at!));
  function openCampaign(c: Campaign) {
    setPlace("");
    setChannel("");
    setOwner("");
    setCampaign(String(c.id));
    setView("All");
    pick(c.starts);
    document.getElementById("calendar-top")?.scrollIntoView();
  }
  return (
    <div className="planner" id="calendar-top">
      <div className="cal-top">
        <p>
          <Clock3 size={16} /> IST · Plans are reminders. Only confirmed
          Facebook schedules publish.
        </p>
        {write && (
          <button
            onClick={() =>
              create(place || directory[0].station, channel || "Facebook")
            }
          >
            <Plus />
            New post
          </button>
        )}
        {write && (
          <button
            className="primary"
            onClick={() =>
              show({ type: "post", day, campaign: Number(campaign) })
            }
          >
            <CalendarPlus />
            Plan post
          </button>
        )}
      </div>
      {(queued.length > 0 || desk.schedules.length > 0) && (
        <section className="panel fb-queue">
          <h2>Facebook publishing · {queued.length} scheduled</h2>
          <small>
            All stations · Refresh the workspace for the latest status.
          </small>
          {queued.map((i) => (
            <button key={i.id} onClick={() => select(i)}>
              <strong>{i.title}</strong>
              <span>
                {i.schedule_at?.replace("T", " ")} IST · {i.schedule_admin}
              </span>
            </button>
          ))}
          {desk.schedules.length > 0 && (
            <details>
              <summary>
                Schedule history · latest {desk.schedules.length}
              </summary>
              {desk.schedules.map((entry) => {
                const post = items.find((i) => i.id === entry.item);
                return (
                  post && (
                    <button key={entry.id} onClick={() => select(post)}>
                      <strong>
                        {entry.status} · {post.title}
                      </strong>
                      <span>
                        {entry.due} IST · {entry.actor}
                      </span>
                      {entry.note && <small>{entry.note}</small>}
                    </button>
                  )
                );
              })}
            </details>
          )}
        </section>
      )}
      <section className="panel cal-board">
        <div className="cal-heading">
          <h2>{title}</h2>
          <div className="cal-row">
            <button
              aria-label="Previous period"
              onClick={() => move(-1)}
              disabled={
                day.slice(0, 4) <= "2000" &&
                (week ? days[0] < "2000-01-08" : day.slice(5, 7) === "01")
              }
            >
              <ChevronLeft />
            </button>
            <button
              onClick={() => {
                pick(today);
                setView("Day");
              }}
            >
              Today
            </button>
            <button
              aria-label="Next period"
              onClick={() => move(1)}
              disabled={
                day.slice(0, 4) >= "2099" &&
                (week ? days[6] > "2099-12-24" : day.slice(5, 7) === "12")
              }
            >
              <ChevronRight />
            </button>
          </div>
          <div className="cal-row">
            <button aria-pressed={!week} onClick={() => setWeek(false)}>
              Month
            </button>
            <button aria-pressed={week} onClick={() => setWeek(true)}>
              Week
            </button>
          </div>
        </div>
        <div className="cal-filters">
          <select
            aria-label="Filter station"
            value={place}
            onChange={(e) => setPlace(e.target.value)}
          >
            <option value="">All stations</option>
            {directory.map((s) => (
              <option value={s.station} key={s.station}>
                {s.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter platform"
            value={channel}
            onChange={(e) => setChannel(e.target.value)}
          >
            <option value="">All platforms</option>
            {platforms.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
          <select
            aria-label="Filter assignee"
            value={owner}
            onChange={(e) => setOwner(e.target.value)}
          >
            <option value="">All members</option>
            {desk.members.map((m) => (
              <option value={m.id} key={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter campaign"
            value={campaign}
            onChange={(e) => setCampaign(e.target.value)}
          >
            <option value="">All campaigns</option>
            {campaigns.map((c) => (
              <option value={c.id} key={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div className={"month-grid" + (week ? " week-grid" : "")}>
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
            <small key={d}>{d}</small>
          ))}
          {days.map((d) => {
            const events = filtered.filter((i) => i.due!.startsWith(d));
            return (
              <button
                key={d}
                className={
                  (!week && d.slice(0, 7) !== day.slice(0, 7)
                    ? "adjacent "
                    : "") + (d === today ? "is-today" : "")
                }
                aria-pressed={day === d}
                disabled={d < "2000-01-01" || d > "2099-12-31"}
                aria-label={dayLabel(d) + ", " + events.length + " planned"}
                onClick={() => {
                  pick(d);
                  setView("Day");
                }}
              >
                <b>{Number(d.slice(8))}</b>
                {events.slice(0, week ? 4 : 2).map((i) => (
                  <span key={i.id} data-platform={i.platform} title={i.title}>
                    {i.due!.slice(11)} {i.title}
                  </span>
                ))}
                {events.length > (week ? 4 : 2) && (
                  <small>+{events.length - (week ? 4 : 2)}</small>
                )}
                {!!events.length && <em>{events.length}</em>}
              </button>
            );
          })}
        </div>
      </section>
      <div className="cal-bottom">
        <section className="panel">
          <div className="cal-heading">
            <h2>
              {view === "Day"
                ? dayLabel(day)
                : view === "All"
                  ? "All dates"
                  : view}
            </h2>
            <small>{shown.length} posts</small>
          </div>
          <div className="cal-row">
            {["Day", "Next 24h", "Overdue", "All"].map((v) => (
              <button
                key={v}
                aria-pressed={v === view}
                onClick={() => setView(v)}
              >
                {v}
                {v === "Next 24h" || v === "Overdue"
                  ? " " + filtered.filter((i) => reminder(i, now) === v).length
                  : ""}
              </button>
            ))}
          </div>
          {shown.map((i) => (
            <article className="cal-entry" key={i.id}>
              <button className="cal-item" onClick={() => select(i)}>
                <small>
                  {dayLabel(i.due!.slice(0, 10))} · {i.due!.slice(11)} IST ·{" "}
                  {i.platform}
                </small>
                <strong>{i.title}</strong>
                <small>
                  {[
                    station(desk, i),
                    memberName(desk, i.assignee),
                    campaignName(desk, i),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
                <small>
                  {i.schedule_status === "Scheduled" ? "Scheduled" : i.state}{" "}
                  {reminder(i, now) && <b> · {reminder(i, now)}</b>}
                </small>
              </button>
              {canPlan(me, i) && (
                <button
                  aria-label={"Edit plan for " + i.title}
                  onClick={() => show({ type: "post", item: i, day })}
                >
                  <PenLine />
                </button>
              )}
            </article>
          ))}
          {!shown.length && (
            <p className="cal-empty">
              No posts in this view.{" "}
              {write ? "Choose Plan post to add a saved post." : ""}
            </p>
          )}
        </section>
        <section className="panel">
          <div className="cal-heading">
            <h2>Campaigns</h2>
            {manager(me) && (
              <button
                className="text"
                onClick={() => show({ type: "campaign" })}
              >
                <Plus />
                New campaign
              </button>
            )}
          </div>
          {campaigns.map((c) => {
            const linked = plans.filter((i) => i.campaign === c.id),
              shared = linked.filter((i) => i.state === "Shared").length;
            return (
              <article className="campaign" key={c.id}>
                <div className="cal-heading">
                  <strong>{c.name}</strong>
                  {manager(me) && (
                    <button
                      aria-label={"Edit campaign " + c.name}
                      onClick={() => show({ type: "campaign", campaign: c })}
                    >
                      <PenLine />
                    </button>
                  )}
                </div>
                <small>
                  {dayLabel(c.starts)} – {dayLabel(c.ends)}
                </small>
                {c.goal && <p>{c.goal}</p>}
                <CampaignSummary desk={desk} campaign={c} />
                <progress
                  max={linked.length || 1}
                  value={shared}
                  aria-label={c.name + " shared posts"}
                />
                <div className="cal-heading">
                  <small>
                    {shared} of {linked.length} shared
                  </small>
                  <button className="text" onClick={() => openCampaign(c)}>
                    View posts <ChevronRight />
                  </button>
                </div>
              </article>
            );
          })}
          {!campaigns.length && (
            <p className="cal-empty">
              <Flag size={18} /> Group posts across stations and platforms to
              track how many have been shared.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
