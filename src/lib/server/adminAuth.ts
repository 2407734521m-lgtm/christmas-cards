import { createHmac, timingSafeEqual } from "node:crypto";
import { cloudflareBindings } from "./cloudflare";

/**
 * Admin login for /admin (the site has no user accounts, so the back office
 * is locked with one shared password instead). The password lives only in
 * the Cloudflare Worker variable ADMIN_KEY (or ADMIN_KEY in .env.local for
 * local dev) — never in code, never in a log.
 *
 * A successful login sets an httpOnly cookie holding an HMAC of a fixed
 * string under the password itself, so the server can verify the session
 * without storing anything. The cookie lasts 7 days.
 */

export const ADMIN_COOKIE = "cc_admin";
const ADMIN_COOKIE_MAX_AGE = 7 * 24 * 3600;
const SESSION_LABEL = "christmas-cards-admin-session";

/** The configured password, or null when nobody set one yet. */
export async function getAdminKey(): Promise<string | null> {
  const env = await cloudflareBindings();
  const key = env?.ADMIN_KEY ?? process.env.ADMIN_KEY ?? "";
  return key.length > 0 ? key : null;
}

/** Constant-time comparison: no early exit, and a dummy compare on mismatch length. */
export function keysEqual(candidate: string, expected: string): boolean {
  const a = Buffer.from(candidate, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) {
    // Still spend the comparison so length alone does not leak timing.
    timingSafeEqual(Buffer.alloc(b.length), b);
    return false;
  }
  return timingSafeEqual(a, b);
}

function sessionToken(key: string): string {
  return createHmac("sha256", key).update(SESSION_LABEL).digest("hex");
}

/** Cookie header value for a fresh login. */
export function adminSessionCookie(key: string, secure: boolean): string {
  const parts = [
    `${ADMIN_COOKIE}=${sessionToken(key)}`,
    "HttpOnly",
    "Path=/",
    "SameSite=Lax",
    `Max-Age=${ADMIN_COOKIE_MAX_AGE}`,
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

/** Cookie header value that clears the session. */
export function clearAdminSessionCookie(): string {
  return `${ADMIN_COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`;
}

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return rest.join("=");
  }
  return null;
}

/** True when the request carries a session cookie matching the configured password. */
export async function isAdminRequest(request: Request): Promise<boolean> {
  const key = await getAdminKey();
  if (!key) return false;
  const token = readCookie(request, ADMIN_COOKIE);
  if (!token) return false;
  return keysEqual(token, sessionToken(key));
}
