import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
  copyFileSync,
  constants,
  realpathSync,
} from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync, spawn } from "node:child_process";
import { createServer } from "node:net";
import { randomBytes } from "node:crypto";
import { createInterface } from "node:readline/promises";

const win = process.platform === "win32";
const source = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = win ? "D:\\ANRVS-Social-Hub" : source;
const stopping = process.argv.includes("--stop");
const setupOnly = process.argv.includes("--setup-only");
const preview = process.argv[2] === "--preview";
const backup = process.argv[2] === "--backup-check";
const verify = process.argv[2] === "--verify-backup";
const port = 55437;
const base = win
  ? join(process.env.LOCALAPPDATA, "ANRVS-Social-Hub")
  : join(root, ".local-db");
const data = join(base, "pgdata");
const dbfile = join(base, "connection.txt");
const files = [
  ".env.example",
  ".gitignore",
  ".vercelignore",
  "HOSTING.md",
  "CLOUD.md",
  "scripts/cloud-data.ps1",
  "scripts/cloud-data.mjs",
  "scripts/workspace-copy.mjs",
  "lib/cloud-social.ts",
  "app/cloud-tools.tsx",
  "app/cloud.css",
  "tests/cloud-social.test.mjs",
  "tests/workspace-copy.test.mjs",
  "lib/hosting.mjs",
  "scripts/setup-cloud.mjs",
  "scripts/setup-cloud.ps1",
  "tests/hosting.test.mjs",
  "START.cmd",
  "STOP-DB.cmd",
  "README.md",
  "BLUEPRINT.md",
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "next.config.mjs",
  "tests/preview.test.mjs",
  "app/api/hub/route.ts",
  "app/layout.tsx",
  "app/page.tsx",
  "app/team.tsx",
  "app/calendar.tsx",
  "app/calendar.css",
  "lib/calendar.ts",
  "lib/media-store.ts",
  "lib/image-plan.ts",
  "tests/image-plan.test.mjs",
  "app/versions.tsx",
  "app/versions.css",
  "app/accounts.tsx",
  "app/instagram.tsx",
  "app/social-view.tsx",
  "app/social-view.css",
  "lib/social-view.ts",
  "tests/social-view.test.mjs",
  "app/x-panel.tsx",
  "lib/x-account.ts",
  "tests/x-account.test.mjs",
  "lib/instagram.ts",
  "lib/instagram-store.ts",
  "tests/instagram.test.mjs",
  "app/facebook-feed.tsx",
  "app/facebook-inbox.tsx",
  "app/comments.tsx",
  "app/reply-batch.tsx",
  "app/reply-guide.tsx",
  "lib/reply-guide.ts",
  "lib/reply-assist.ts",
  "lib/reply-context.ts",
  "app/station-proof.tsx",
  "app/tracker-import.tsx",
  "lib/tracker.ts",
  "lib/tracker-csv.mjs",
  "tests/tracker.test.mjs",
  "app/reply-assist.tsx",
  "tests/reply-assist.test.mjs",
  "tests/reply-guide.test.mjs",
  "app/comments.css",
  "lib/inbox.ts",
  "lib/moderation.mjs",
  "tests/inbox.test.mjs",
  "app/facebook-delivery.tsx",
  "app/accounts.css",
  "scripts/scheduler.mjs",
  "tests/schedule.test.mjs",
  "lib/source-store.ts",
  "lib/source-review.ts",
  "app/source-review.tsx",
  "lib/media-page.ts",
  "tests/source-review.test.mjs",
  "app/editorial.tsx",
  "app/editorial.css",
  "lib/editorial.ts",
  "tests/editorial.test.mjs",
  "app/today.tsx",
  "app/today.css",
  "lib/today.ts",
  "tests/today.test.mjs",
  "app/strategy.tsx",
  "app/strategy.css",
  "lib/strategy.ts",
  "tests/strategy.test.mjs",
  "app/weekly.tsx",
  "lib/weekly.ts",
  "tests/weekly.test.mjs",
  "app/analytics.tsx",
  "app/analytics.css",
  "lib/analytics.ts",
  "tests/analytics.test.mjs",
  "lib/facebook.ts",
  "tests/facebook.test.mjs",
  "app/assistant.css",
  "app/assistant.tsx",
  "lib/assistant.ts",
  "app/media.css",
  "app/media.tsx",
  "app/image-review.tsx",
  "app/stations.tsx",
  "app/stations.css",
  "app/workspace.tsx",
  "app/workspace.css",
  "app/globals.css",
  "lib/desk.ts",
  "lib/evidence.ts",
  "tests/evidence.test.mjs",
  "lib/password.mjs",
  "public/rail.svg",
  "scripts/local.mjs",
  "scripts/backup.mjs",
  "tests/backup.test.mjs",
  "app/pager.tsx",
  "lib/session.mjs",
  "lib/retention.ts",
  "scripts/setup.mjs",
  "scripts/schema.sql",
  "tests/assistant.test.mjs",
  "tests/desk.test.mjs",
  "tests/workflow.test.mjs",
];
function run(bin, args, settings = {}) {
  const out = spawnSync(bin, args, {
    stdio: "inherit",
    cwd: root,
    ...settings,
  });
  if (out.error) throw out.error;
  if (out.status !== 0)
    throw Error("Could not finish " + bin + ". See the message above.");
}
function installFolder() {
  if (!win || stopping || source.toLowerCase() === root.toLowerCase()) return;
  if (!existsSync("D:\\"))
    throw Error("Drive D: is unavailable. No files have been copied.");
  if (existsSync(root))
    throw Error(
      "Folder already exists. No files overwritten. Open " +
        root +
        "\\START.cmd if it is your ANRVS project.",
    );
  for (const f of files)
    if (!existsSync(join(source, f)))
      throw Error("Missing " + f + ". Extract all files first.");
  mkdirSync(root);
  for (const f of files) {
    const dest = join(root, f);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(join(source, f), dest, constants.COPYFILE_EXCL);
  }
  console.log(
    "Created " + root + ". Use START.cmd from this folder next time.",
  );
}
function postgres() {
  const old = join(data, "PG_VERSION");
  const versions = existsSync(old)
    ? [readFileSync(old, "utf8").trim()]
    : ["18", "17", "16", "15", "19"];
  const binDirs = [
    process.env.ANRVS_PG_BIN,
    ...versions.map((v) =>
      join(
        process.env.ProgramFiles || "C:\\Program Files",
        "PostgreSQL",
        v,
        "bin",
      ),
    ),
  ].filter(Boolean);
  const find = (tool) => tool + (win ? ".exe" : "");
  const dir = binDirs.find((d) =>
    ["postgres", "initdb", "pg_ctl"].every((t) => existsSync(join(d, find(t)))),
  );
  if (!dir)
    throw Error(
      "PostgreSQL tools were not found. Set ANRVS_PG_BIN to your PostgreSQL bin folder. See README.md.",
    );
  const tool = (t) => join(dir, find(t));
  const ctl = (...args) => run(tool("pg_ctl"), ["-D", data, ...args]);
  const running = () =>
    existsSync(old) &&
    spawnSync(tool("pg_ctl"), ["-D", data, "status"], { stdio: "ignore" })
      .status === 0;
  return { tool, ctl, running };
}
async function available(number) {
  await new Promise((ok, fail) => {
    const srv = createServer();
    srv.once("error", () =>
      fail(
        Error(
          "Port " +
            number +
            " is in use. Check whether a previous session is already running.",
        ),
      ),
    );
    srv.listen(number, "127.0.0.1", () => srv.close(ok));
  });
}
async function database(pg) {
  mkdirSync(base, { recursive: true, mode: 0o700 });
  if (!existsSync(dbfile)) {
    if (existsSync(data))
      throw Error(
        "Existing cluster has no matching connection file. Stopping to preserve data.",
      );
    const password = randomBytes(32).toString("hex");
    writeFileSync(
      dbfile,
      "postgresql://anrvs:" + password + "@127.0.0.1:" + port + "/postgres",
      { flag: "wx", mode: 0o600 },
    );
  }
  const url = readFileSync(dbfile, "utf8").trim();
  if (
    !/^postgresql:\/\/anrvs:[0-9a-f]{64}@127\.0\.0\.1:55437\/postgres$/.test(
      url,
    )
  )
    throw Error("Unexpected local database configuration. No changes made.");
  if (!existsSync(join(data, "PG_VERSION"))) {
    const tmp = join(base, "init-" + randomBytes(6).toString("hex"));
    writeFileSync(tmp, new URL(url).password + "\n", {
      flag: "wx",
      mode: 0o600,
    });
    try {
      run(pg.tool("initdb"), [
        "-D",
        data,
        "-U",
        "anrvs",
        "--pwfile=" + tmp,
        "-A",
        "scram-sha-256",
        "--no-locale",
        "-E",
        "UTF8",
      ]);
    } finally {
      unlinkSync(tmp);
    }
  }
  if (!pg.running()) {
    await available(port);
    pg.ctl(
      "-l",
      join(base, "postgres.log"),
      "-o",
      "-h 127.0.0.1 -p " + port + (win ? "" : " -k ''"),
      "-w",
      "start",
    );
  }
  return url;
}
async function main() {
  if (Number(process.versions.node.split(".")[0]) < 24)
    throw Error("Use Node 24.12+ or 26.");
  if (process.argv.length !== 2 && !(verify && process.argv.length === 4) &&
      !(process.argv.length === 3 && (stopping || setupOnly || preview || backup)))
    throw Error("Use one supported launcher option. No service was started.");
  if (backup || verify) {
    const { backupCheck } = await import("./backup.mjs");
    const pg = postgres();
    if (pg.running()) throw Error("Close the app and stop its private database first.");
    return backupCheck(base, pg.tool("postgres"), verify ? process.argv[3] : undefined);
  }
  if (preview && ![dbfile,join(data,"PG_VERSION"),join(base,"facebook.key")].every(p => existsSync(p)))
    throw Error("Preview requires the existing ANRVS-029 installation. No database or key was created.");
  installFolder();
  if (stopping && !existsSync(join(data, "PG_VERSION"))) {
    console.log("No private database found.");
    return;
  }
  const pg = postgres();
  if (stopping) {
    if (pg.running()) pg.ctl("-m", "fast", "-w", "stop");
    else console.log("Private database is already stopped.");
    return;
  }
  process.chdir(root);
  console.log("ANRVS Social Hub | " + realpathSync(root));
  if (!setupOnly) await available(3000);
  if (
    !existsSync(join(root, "node_modules", "next", "dist", "bin", "next")) ||
    !existsSync(join(root,"node_modules","sharp","package.json")) ||
    !existsSync(join(root, "node_modules", ".package-lock.json"))
  ) {
    console.log(
      "Installing project dependencies. Internet is required on the first run.",
    );
    if (win)
      run(process.env.ComSpec || "cmd.exe", [
        "/d",
        "/c",
        "npm.cmd ci --no-fund --no-audit",
      ]);
    else run("npm", ["ci", "--no-fund", "--no-audit"]);
  }
  process.env.DATABASE_URL = await database(pg);
  // Keep this server key outside pgdata. An existing key must survive every restart.
  const keyPath = join(base, "facebook.key");
  if (!preview && !existsSync(keyPath))
    writeFileSync(keyPath, randomBytes(32).toString("hex"), {
      flag: "wx",
      mode: 0o600,
    });
  process.env.ANRVS_SOCIAL_KEY = preview ? "disabled" : readFileSync(keyPath, "utf8").trim();
  process.env.ANRVS_PREVIEW = preview ? "1" : "0";
  process.env.NEXT_TELEMETRY_DISABLED = "1";
  console.log(
    "Private project database ready. Your regular PostgreSQL service is unchanged.",
  );
  if (!preview) run(process.execPath, ["scripts/setup.mjs"]);
  if (setupOnly) return;
  if (!preview && process.stdin.isTTY) {
    const terminal = createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    await terminal.question(
      "Save any new admin password above privately. Press Enter to launch the app. ",
    );
    terminal.close();
  }
  const url = "http://127.0.0.1:3000";
  console.log(
    "Opening " +
      url +
      " | Leave this window open. Press Ctrl+C to stop the app.",
  );
  const startScheduler = preview ? null :
    (await import(pathToFileURL(join(root,"scripts","scheduler.mjs")).href)).startScheduler;
  process.env.ANRVS_LOCAL_SCHEDULER = preview ? "0" : "1";
  const child = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "dev",
      "--webpack",
      "-H",
      "127.0.0.1",
      "-p",
      "3000",
    ],
    { cwd: root, stdio: "inherit" },
  );
  let done = false;
  let stopWorker;
  child.once("spawn", () => {
    if (!startScheduler) {
      console.log("Local preview. Facebook requests and scheduler disabled. Local edits still save.");
      return;
    }
    stopWorker = startScheduler();
    console.log("Facebook scheduler running. Only explicitly confirmed schedules can publish.");
  });
  child.once("exit", (code) => {
    done = true;
    stopWorker?.();
    process.exitCode = code ?? 0;
  });
  child.once("error", () => {
    done = true;
    stopWorker?.();
    process.exitCode = 1;
    console.error("Could not launch Next.js.");
  });
  for (let n = 0; n < 90 && !done; n++) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (response.ok && (await response.text()).includes("Social Hub")) {
        console.log("Ready at " + url);
        if (win)
          spawn(
            process.env.ComSpec || "cmd.exe",
            ["/d", "/c", "start", "", url],
            { stdio: "ignore" },
          ).unref();
        return;
      }
    } catch {}
  }
}
main().catch((e) => {
  console.error("ANRVS setup: " + e.message);
  process.exitCode = 1;
});
