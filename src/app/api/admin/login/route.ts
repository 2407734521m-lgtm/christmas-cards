import { adminSessionCookie, getAdminKey, isAdminRequest, keysEqual } from "@/lib/server/adminAuth";
import { fail, ok, readJson, toErrorResponse } from "@/lib/server/http";

/**
 * POST /api/admin/login { key } — checks the password against ADMIN_KEY
 * (Cloudflare Worker variable, or ADMIN_KEY in .env.local for local dev).
 * Never logs the submitted password.
 */
export async function POST(request: Request): Promise<Response> {
  try {
    const key = await getAdminKey();
    if (!key) {
      return fail("后台还没设置口令：Cloudflare 控制台 → Workers → christmas-letters → 设置 → 变量 → 加 ADMIN_KEY，粘贴口令", 503);
    }
    const body = (await readJson(request)) as { key?: unknown };
    const candidate = typeof body.key === "string" ? body.key : "";
    if (!keysEqual(candidate, key)) return fail("口令不对", 401);
    const secure = new URL(request.url).protocol === "https:";
    const res = ok({ loggedIn: true });
    res.headers.set("Set-Cookie", adminSessionCookie(key, secure));
    return res;
  } catch (error) {
    return toErrorResponse(error, "POST /api/admin/login");
  }
}

/** GET /api/admin/login — is this browser logged in, and is a password set at all? */
export async function GET(request: Request): Promise<Response> {
  try {
    const key = await getAdminKey();
    return ok({ configured: key !== null, loggedIn: await isAdminRequest(request) });
  } catch (error) {
    return toErrorResponse(error, "GET /api/admin/login");
  }
}
