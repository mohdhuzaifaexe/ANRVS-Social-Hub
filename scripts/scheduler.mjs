import pg from "pg";
import { dispatchNext } from "../lib/facebook.ts";

// Runs inside START.cmd's Node process, independent of browser tabs and hot reload.
export function startScheduler(dispatch = dispatchNext) {
  const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    max: 1,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000,
  });
  const warn = () =>
    console.error(
      "Facebook scheduler unavailable. Check the database and review Calendar before retrying.",
    );
  pool.on("error", warn);
  let stopped = false;
  let timer;
  async function tick() {
    let client;
    let delay = 10000;
    try {
      client = await pool.connect();
      if (!stopped && (await dispatch(client))) delay = 250;
    } catch {
      client?.release(true);
      client = null;
      warn();
    } finally {
      client?.release();
      if (!stopped) timer = setTimeout(tick, delay);
    }
  }
  void tick();
  return () => {
    stopped = true;
    clearTimeout(timer);
    void pool.end();
  };
}
