import type { PoolClient } from "pg";
import { analyzeComment } from "./assistant";
import { attribution } from "./analytics";
import { contextFor, evidenceState, parentCaption, themes } from "./reply-guide";
import { latestRecords } from "./evidence";
import { isBuiltInStation, type Entry, type Station, type CommentThread } from "./desk";
import { blocked } from "./moderation.mjs";
import { AssistError, screen, topics, type AssistInput, type Plan } from "./reply-assist";

const mismatch = () =>
  new AssistError("Check the selected station and route. Use a template after manual review.", 409);
const incomplete = () =>
  new AssistError("Use one complete railway question or complaint with a clear topic.");
const sourceConflict = () =>
  new AssistError(
    "Several records may apply. Check the current documents manually before replying.",
    409,
  );

// Rebuild from the server's own data. Never forward titles, notes, links, captions or comment text.
export async function prepare(c: PoolClient, input: AssistInput, today: string): Promise<Plan> {
  const { incoming, station, linked, style } = input;
  screen(incoming);
  const directory: Station[] = (await c.query("SELECT station,name,hindi,code FROM stations")).rows;
  if (!directory.some((d) => d.station === station)) throw mismatch();
  const matches = (text: string) => attribution({ text, id: "", link: "" }, "", [], directory).keys;
  const routeCheck = (text: string) => {
    const found = matches(text);
    if (found.some((s) => s !== station)) throw mismatch();
    return found;
  };
  const named = routeCheck(incoming);
  let caption = "";
  if (linked) {
    if (input.platform !== "Facebook") throw mismatch();
    const [page, post, comment] = linked.split(":");
    const { rows } = await c.query(
      "SELECT feed,comment_threads -> $2::text AS thread FROM facebook_connection WHERE slot=1 AND page_id=$1",
      [page, post],
    );
    const thread: CommentThread | undefined = rows[0]?.thread;
    const list = thread?.comments.filter((r) => r.id === comment) ?? [];
    const target = list[0];
    if (
      list.length !== 1 ||
      !target ||
      target.own ||
      target.hidden ||
      target.truncated !== false ||
      blocked(target) ||
      target.text !== incoming
    )
      throw new AssistError(
        "Check the original comment. Hidden, edited or incomplete text is unavailable.",
        409,
      );
    caption = parentCaption(linked, page, rows[0].feed);
    if (!caption) throw incomplete();
    routeCheck(caption);
  }
  const analysis = analyzeComment(incoming, caption);
  const guide = contextFor(incoming, caption, analysis);
  if (
    analysis.sensitive ||
    analysis.multiple ||
    guide.mismatch ||
    guide.named.length > 1 ||
    !guide.topic ||
    !Object.hasOwn(topics, guide.topic) ||
    (!analysis.question && analysis.intent !== "Complaint" && !analysis.evidence)
  )
    throw incomplete();
  const topic = guide.topic;
  const timing = /कब|तारीख|समय.सीमा|\b(?:kab|kb|when|date|timeline)\b/iu.test(incoming);
  const facility =
    analysis.intent === "Complaint" &&
    [
      "Coach display",
      "Lift",
      "Escalator",
      "Drinking water",
      "Toilet",
      "Lighting",
      "Ticket machine",
    ].includes(topic);
  const need = facility
    ? "facility"
    : timing
      ? "timing"
      : analysis.evidence || guide.warn
        ? "source"
        : "update";
  const result: Plan = {
    topic,
    style,
    need,
    station: isBuiltInStation(station) ? station : "other local station",
    evidence: "none",
    reference: "No current checked document for this question",
  };
  // With no explicit station, never borrow a document just from a default dropdown.
  if (!named.length || !isBuiltInStation(station)) return result;
  const rows: Entry[] = (
    await c.query(
      `SELECT topic,revision,station,title,status,evidence,source_checked,
   to_char(document_date,'YYYY-MM-DD') AS document_date FROM
   (SELECT DISTINCT ON (topic) topic,revision,station,title,status,evidence,source_checked,document_date,
     to_jsonb(station_log)->'tracker'->>'operation' AS operation
    FROM station_log ORDER BY topic,revision DESC) latest WHERE station=$1 AND operation IS DISTINCT FROM 'Archive'`,
      [station],
    )
  ).rows;
  const latest = latestRecords(rows);
  const specific = latest.filter((row) => themes(row.title).includes(topic));
  const surveys = latest.filter((row) => themes(row.title).includes("Survey"));
  const candidates = specific.filter((row) => row.evidence !== "None");
  const surveyOnly = topic === "Passenger service" && timing && !candidates.length;
  const eligible = surveyOnly ? surveys.filter((row) => row.evidence !== "None") : candidates;
  if (eligible.length > 1 || new Set(specific.map((row) => row.status)).size > 1)
    throw sourceConflict();
  const record = eligible[0];
  if (!record || evidenceState(record, today) !== "Document checked") return result;
  routeCheck(record.title);
  const tags = themes(record.title);
  if (tags.some((tag) => tag !== topic && !(topic === "Passenger service" && tag === "Survey")))
    throw sourceConflict();
  const survey = topic === "Passenger service" && tags.includes("Survey");
  return {
    ...result,
    evidence: survey ? "survey" : "related",
    reference: [
      survey ? "Survey only" : topic,
      record.evidence,
      record.document_date,
      "Revision " + record.revision,
    ].join(" · "),
  };
}
