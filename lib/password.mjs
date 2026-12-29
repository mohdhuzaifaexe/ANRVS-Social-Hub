import { randomBytes, scrypt, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";
const derive = promisify(scrypt);
export const random = () => randomBytes(32).toString("base64url");
export const digest = (code) => createHash("sha256").update(code).digest("hex");
export async function hashPassword(value, salt = random()) {
  const key = await derive(value, salt, 64, {
    N: 131072,
    r: 8,
    p: 1,
    maxmem: 192 * 1024 * 1024,
  });
  return salt + "." + key.toString("hex");
}
export async function matches(value, stored) {
  const candidate = await hashPassword(value, stored.split(".")[0]);
  return timingSafeEqual(Buffer.from(candidate), Buffer.from(stored));
}
