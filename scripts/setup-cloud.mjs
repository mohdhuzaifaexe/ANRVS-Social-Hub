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

if (import.meta.main) {
  const options = neonOptions(process.env.ANRVS_NEON_DIRECT, false);
  if (!options || process.env.CI || process.env.VERCEL || !process.stdout.isTTY) {
    console.error(
      "Run the setup from an interactive local terminal with a direct Neon URL and required TLS.",
    );
    process.exitCode = 1;
  } else {
    const client = new pg.Client({ ...options, connectionTimeoutMillis: 15000 });
    try {
      await client.connect();
      const password = await bootstrap(client);
      if (password)
        console.log(
          "Save privately now. This is shown once.\nUsername: admin\nPassword: " + password,
        );
      else console.log("Cloud schema checked. Existing users unchanged.");
    } catch {
      console.error(
        "Setup failed. Check the direct URL, access and empty database. Do not share connection strings or passwords.",
      );
      process.exitCode = 1;
    } finally {
      await client.end().catch(() => {});
    }
  }
}
