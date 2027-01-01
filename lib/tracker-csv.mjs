// Shared tokenizer. Only the browser may project a wider export into the server format.
export const columns = [
  "external_id",
  "station_code",
  "record_type",
  "title",
  "document_date",
  "source_url",
  "updated_at",
];
export const headers = columns.join(",");

/** @param {string} csv */
export function tokenize(csv, maxColumns = 7) {
  const text = csv.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (/[\u0000\uFFFD]/u.test(text)) throw new Error("Check the CSV encoding. Use UTF-8.");
  /** @type {string[][]} */
  const lines = [];
  /** @type {string[]} */
  let fields = [],
    field = "",
    quoted = false,
    closed = false;
  const bad = () => new Error("Check the CSV quoting and the column count.");
  for (let i = 0; i <= text.length; i++) {
    const char = text[i] ?? "\n";
    if (quoted) {
      if (char !== '"') field += char;
      else if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (char === "," || char === "\n") {
      fields.push(field.trim());
      field = "";
      closed = false;
      if (fields.length > maxColumns) throw bad();
      if (char === "\n") {
        if (fields.length > 1 || fields[0]) lines.push(fields);
        fields = [];
      }
    } else if (closed) throw bad();
    else if (char === '"') {
      if (field) throw bad();
      quoted = true;
    } else field += char;
  }
  if (quoted) throw bad();
  return lines;
}

// Never infer column meanings from row values. Ambiguous suggestions require a choice.
const aliases = [
  ["externalid", "trackerid", "recordid"],
  ["stationcode", "railwaystationcode"],
  ["recordtype", "recordkind"],
  ["title", "recordtitle"],
  ["documentdate", "docdate"],
  ["sourceurl", "sourcelink", "publicurl"],
  ["updatedat", "lastupdated", "modifiedat"],
];
const key = (name) =>
  name
    .normalize("NFC")
    .toLowerCase()
    .replace(/[ _.-]+/g, "");
const size = (text) => new TextEncoder().encode(text).byteLength;
export function readExport(text) {
  if (size(text) > 24576) throw Error("Choose a UTF-8 CSV up to 24 KiB.");
  const [names = [], ...rows] = tokenize(text, 64);
  if (names.some((n) => key(n) === "weekstartist") && names.some((n) => key(n) === "metricortopic"))
    throw Error("This is a weekly report. Choose a Railway Tracker export instead.");
  if (
    names.length < 5 ||
    names.some((n) => !key(n) || n.length > 120 || /[\p{Cc}\u202A-\u202E\u2066-\u2069]/u.test(n)) ||
    new Set(names.map((n) => n.normalize("NFC").toLowerCase())).size !== names.length
  )
    throw Error("Use 5–64 unique, non-empty headings, each up to 120 characters.");
  if (!rows.length || rows.length > 100) throw Error("Choose 1–100 data rows.");
  const bad = rows.findIndex((r) => r.length !== names.length);
  if (bad >= 0)
    throw Error(
      "Data row " + (bad + 1) + " does not match the heading count. Check commas and quotes.",
    );
  const mapping = aliases.map((group) => {
    const matches = names.filter((n) => group.includes(key(n)));
    return matches.length === 1 ? names.indexOf(matches[0]) : -1;
  });
  return { names, rows, mapping };
}

/** @param {number[]} mapping */
export function mappingProblem(mapping, width) {
  const used = mapping.filter((i) => i >= 0);
  if (
    mapping.length !== columns.length ||
    mapping.some(
      (i, k) =>
        !Number.isInteger(i) || i >= width || (i < 0 && !(i === -2 && (k === 4 || k === 5))),
    )
  )
    return "Choose a column for each field. Use Leave blank only for a missing date or URL.";
  if (new Set(used).size !== used.length) return "Use each input column only once.";
  return "";
}

function escapeCell(value) {
  return /[",\r\n]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value;
}
export function projectExport({ names, rows, mapping }) {
  const problem = mappingProblem(mapping, names.length);
  if (problem) throw Error(problem);
  const text = [
    headers,
    ...rows.map((row) => mapping.map((i) => (i === -2 ? "" : escapeCell(row[i]))).join(",")),
  ].join("\n");
  if (size(text) > 24576) throw Error("Mapped CSV exceeds 24 KiB. Split it into smaller batches.");
  return text;
}
