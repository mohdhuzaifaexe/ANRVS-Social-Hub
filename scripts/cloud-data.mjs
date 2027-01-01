import pg from "pg";
import { join } from "node:path";
import { mkdir, readFile, writeFile, lstat } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { directInput, terminalError } from "./setup-cloud.mjs";
import {
  capture,
  CopyIssue,
  destination,
  planId,
  protect,
  rehearse,
  unlock,
} from "./workspace-copy.mjs";

function need(ok, message) {
  if (!ok) throw new CopyIssue(message);
}
async function run() {
  need(
    !terminalError(process.env, process.stdout.isTTY) && process.platform === "win32",
    "Use an interactive local Windows terminal.",
  );
  const [mode, backupId, confirmed] = process.argv.slice(2);
  need(
    ["Plan", "Migrate", "Backup", "Verify", "RestorePlan", "Restore"].includes(mode),
    "Unsupported action.",
  );
  const fromFile = ["Verify", "RestorePlan", "Restore"].includes(mode);
  const write = mode === "Migrate" || mode === "Restore";
  const password = process.env.ANRVS_BACKUP_PHRASE;
  const { options, error } = directInput(process.env.ANRVS_NEON_DIRECT);
  delete process.env.ANRVS_NEON_DIRECT;
  delete process.env.ANRVS_BACKUP_PHRASE;
  if (mode !== "Verify") need(options, error);
  const base = join(process.env.LOCALAPPDATA, "ANRVS-Social-Hub");
  const folder = join(base, "cloud-backups");
  const read = async (id) => {
    need(/^[0-9]{14}-[0-9a-f]{12}$/.test(id), "Invalid backup ID.");
    const file = join(folder, id + ".backup");
    const info = await lstat(file);
    need(info.isFile() && info.size <= 96 * 1024 * 1024 + 52, "Check the encrypted backup file.");
    return unlock(await readFile(file), password);
  };
  const url = (await readFile(join(base, "connection.txt"), "utf8")).trim();
  need(
    /^postgresql:\/\/anrvs:[0-9a-f]{64}@127\.0\.0\.1:55437\/postgres$/.test(url),
    "Unexpected laptop connection.",
  );
  const local = new pg.Client({ connectionString: url, connectionTimeoutMillis: 5000 });
  const cloud =
    mode !== "Verify" ? new pg.Client({ ...options, connectionTimeoutMillis: 15000 }) : undefined;
  const backup = async () => {
    const data = await capture(cloud, "cloud");
    const id =
      new Date().toISOString().replace(/\D/g, "").slice(0, 14) +
      "-" +
      randomBytes(6).toString("hex");
    const bytes = protect(data, password);
    await mkdir(folder, { recursive: true, mode: 0o700 });
    await writeFile(join(folder, id + ".backup"), bytes, { mode: 0o600, flag: "wx" });
    const copy = await read(id);
    need(JSON.stringify(copy) === JSON.stringify(data), "Backup read-back failed.");
    await rehearse(local, copy);
    console.log("Encrypted cloud content backup and isolated restore verified. Backup ID " + id);
  };
  try {
    await local.connect();
    await cloud?.connect();
    if (mode === "Backup") return await backup();
    const data = fromFile ? await read(backupId) : await capture(local, "local");
    const seeds = await rehearse(local, data);
    console.log("Isolated restore passed. All included columns and media matched.");
    console.table(Object.fromEntries(Object.entries(data.data).map(([k, v]) => [k, v.length])));
    if (mode === "Verify") return;
    await destination(cloud, data, seeds);
    const id = planId(data, [options.host, options.database, options.user]);
    console.log("Target " + options.host + " / " + options.database);
    console.log(
      "Original admin retained. All other imported accounts disabled. No login secrets, social connections or scheduling jobs copied.",
    );
    if (!write) {
      console.log("Read-only plan passed. No Neon changes. Plan ID " + id);
      return;
    }
    need(confirmed === id, "Plan or destination changed. Run a new plan first.");
    if (mode === "Migrate") await backup();
    await destination(cloud, data, seeds, true);
    console.log(
      "Content copied and checked in one transaction. Refresh and verify the workspace before inviting the team.",
    );
  } finally {
    await local.end().catch(() => {});
    if (cloud) await cloud.end().catch(() => {});
  }
}
run().catch((e) => {
  console.error(
    e instanceof CopyIssue
      ? e.message
      : "Stopped. Check the private database, direct URL, permissions, disk space and schema. After a connection loss verify the target before retrying.",
  );
  process.exitCode = 1;
});
