// Server-only. The deployment domain comes from Vercel, never from a request.
export function hosted(env = process.env) {
  return Boolean(
    env.VERCEL ||
    env.VERCEL_ENV ||
    env.ANRVS_HOSTED === "1" ||
    env.DATABASE_URL?.includes(".neon.tech"),
  );
}

export function productionHost(env = process.env) {
  const host = env.VERCEL_PROJECT_PRODUCTION_URL || "";
  if (
    env.VERCEL !== "1" ||
    env.VERCEL_ENV !== "production" ||
    env.ANRVS_HOSTED !== "1" ||
    env.ANRVS_PREVIEW === "1" ||
    !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.vercel\.app$/.test(host)
  )
    return null;
  return host;
}

export function allowedRequest(headers, protocol, write, env = process.env) {
  const host = headers.get("host") || "";
  if (hosted(env)) {
    if (
      !host ||
      host !== productionHost(env) ||
      protocol !== "https:" ||
      headers.get("x-forwarded-proto") !== "https"
    )
      return false;
  } else if (!/^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(host)) return false;
  return !write || headers.get("origin") === protocol + "//" + host;
}

// Parse into explicit pg options so a query string cannot override the host or TLS.
export function neonOptions(raw, pooled) {
  try {
    const url = new URL(raw);
    const host = url.hostname;
    if (
      !["postgresql:", "postgres:"].includes(url.protocol) ||
      !/^ep-[a-z0-9-]+(?:\.[a-z0-9-]+)+\.neon\.tech$/.test(host) ||
      host.split(".")[0].endsWith("-pooler") !== pooled ||
      (url.port && url.port !== "5432") ||
      !url.username ||
      !url.password ||
      !/^\/[a-zA-Z0-9_-]+$/.test(url.pathname) ||
      url.hash ||
      [...url.searchParams.keys()].some(
        (k) =>
          !["sslmode", "channel_binding"].includes(k) || url.searchParams.getAll(k).length !== 1,
      ) ||
      !["verify-full", "require"].includes(url.searchParams.get("sslmode")) ||
      (url.searchParams.has("channel_binding") &&
        url.searchParams.get("channel_binding") !== "require")
    )
      return null;
    return {
      host,
      port: 5432,
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      database: url.pathname.slice(1),
      ssl: { rejectUnauthorized: true },
      enableChannelBinding: true,
    };
  } catch {
    return null;
  }
}

export const cloudTables = `CREATE TABLE IF NOT EXISTS gemini_daily_usage (
  day date PRIMARY KEY, calls integer NOT NULL CHECK (calls > 0)
)`;
