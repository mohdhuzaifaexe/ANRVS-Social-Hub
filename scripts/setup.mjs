import pg from "pg";
import { readFile } from "node:fs/promises";
import { hashPassword, random } from "../lib/password.mjs";
if (!process.env.DATABASE_URL)
  throw Error("Set DATABASE_URL in .env.local first");
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  await client.query(
    await readFile(new URL("./schema.sql", import.meta.url), "utf8"),
  );
  const pw = random().slice(0, 22);
  const first = await client.query(
    "INSERT INTO members(name,role,secret) VALUES('admin','Admin',$1) ON CONFLICT(name) DO NOTHING",
    [await hashPassword(pw)],
  );
  if (first.rowCount)
    console.log(
      "Save this password privately. It is shown only once.\nUsername: admin\nPassword: " +
        pw,
    );
  else console.log("Schema checked. Existing admin credentials unchanged.");
} finally {
  await client.end();
}
