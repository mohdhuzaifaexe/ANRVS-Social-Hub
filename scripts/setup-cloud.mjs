// Manual one-time bootstrap. Never run at build time or from a public handler.
import pg from "pg";
import { readFile } from "node:fs/promises";
import { hashPassword, random } from "../lib/password.mjs";
import { cloudTables, neonOptions } from "../lib/hosting.mjs";

export async function bootstrap(client) {
  const schema = await readFile(new URL("./schema.sql", import.meta.url), "utf8");
  await client.query("BEGIN");
  try {
    await client.query("SET LOCAL search_path TO public");
    await client.query("SELECT pg_advisory_xact_lock(207353, 23)");
    const tables = (await client.query("SELECT tablename FROM pg_tables WHERE schemaname='public'"))
      .rows;
    const fresh = tables.length === 0;
    if (
      !fresh &&
      !["members", "stations", "items", "gemini_daily_usage"].every((name) =>
        tables.some((row) => row.tablename === name),
      )
    )
      throw Error("Choose an empty database.");
    await client.query(schema);
    await client.query(cloudTables);
    let password;
    if (fresh) {
      password = random().slice(0, 24);
      await client.query("INSERT INTO members(name,role,secret) VALUES('admin','Admin',$1)", [
        await hashPassword(password),
      ]);
    }
    await client.query("COMMIT");
    return password;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
}

// Accept a single URL or one common copy format. Never run clipboard contents.
// The original Neon host and TLS checks remain the final authority.
export function directInput(raw) {
  let text = (raw || "").trim();
  if (text.length < 12)
    return { error: "Input too short. Retry with -FromClipboard and copy the URL when prompted." };
  if (text.length > 4096 || /[\r\n\0]/.test(text))
    return { error: "Copy only one connection string, not the entire settings panel." };
  text = text.replace(/^(?:psql\s+|DATABASE_URL(?:_UNPOOLED)?\s*=\s*)/i, "").trim();
  if (text.startsWith("'") || text.startsWith('"')) {
    if (!text.endsWith(text[0]))
      return { error: "Copy the plain connection string without shell arguments." };
    text = text.slice(1, -1);
  }
  if (!/^postgres(?:ql)?:\/\//i.test(text) || /[\s"'<>]/.test(text))
    return { error: "Select Connection string in Neon. Copy only the postgresql:// URL." };
  let u;
  try {
    u = new URL(text);
  } catch {
    return { error: "Invalid connection string. Copy the complete URL from Neon." };
  }
  if (u.hostname.split(".")[0].endsWith("-pooler"))
    return { error: "Pooled URL detected. Turn Connection pooling OFF in Neon, then copy again." };
  if (!u.username || !u.password || /^(?:\*+|•+|%E2%80%A2(?:%E2%80%A2)*)$/i.test(u.password))
    return {
      error: "Missing or masked credentials. Use Neon's Copy button for the connection string.",
    };
  if (!["require", "verify-full"].includes(u.searchParams.get("sslmode")))
    return { error: "Missing required TLS setting. Choose a Neon URL with sslmode=require." };
  if (
    [...u.searchParams.keys()].some(
      (k) => !["sslmode", "channel_binding"].includes(k) || u.searchParams.getAll(k).length !== 1,
    )
  )
    return {
      error:
        "Unsupported or duplicate URL options. Use the standard Neon URL with sslmode and optional channel_binding only.",
    };
  const options = neonOptions(text, false);
  return options
    ? { options }
    : {
        error:
          "Check the direct ep- host under neon.tech, database name, port 5432 and channel_binding=require if present.",
      };
}

export function terminalError(env, tty) {
  if (env.CI || env.VERCEL)
    return "CI or VERCEL is set. Use a new local PowerShell terminal outside deployment tools.";
  if (!tty)
    return "Output is redirected. Use an interactive PowerShell terminal without a pipe or log file.";
  return "";
}

async function run() {
  const blocked = terminalError(process.env, process.stdout.isTTY);
  if (blocked) return blocked;
  if (process.argv[2] === "--check-terminal") return;
  const { options, error } = directInput(process.env.ANRVS_NEON_DIRECT);
  delete process.env.ANRVS_NEON_DIRECT;
  if (error) return error;
  const client = new pg.Client({ ...options, connectionTimeoutMillis: 15000 });
  try {
    await client.connect();
    const password = await bootstrap(client);
    if (password)
      console.log(
        "Save privately now. This is shown once.\nUsername: admin\nPassword: " + password,
      );
    else console.log("Cloud schema checked. Existing users unchanged.");
  } catch (e) {
    if (e?.code === "28P01")
      return "Neon authentication failed. Copy the current connection string for the selected role.";
    if (e?.code === "3D000") return "Database not found. Check the selected Neon database.";
    if (e?.code === "42501")
      return "Permission denied. Select the owner role of the dedicated database.";
    if (e?.message === "Choose an empty database.")
      return "Unrelated tables found. Choose a dedicated empty database.";
    return "Setup failed after input validation. Check network access, TLS, and the Neon project status. Keep credentials private.";
  } finally {
    await client.end().catch(() => {});
  }
}

if (import.meta.main) {
  const error = await run();
  if (error) {
    console.error(error);
    process.exitCode = 1;
  }
}
