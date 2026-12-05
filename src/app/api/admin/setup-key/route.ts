import { hashAdminKey, keysEqual, setAdminKeyHash } from "@/lib/server/adminAuth";
import { cloudflareBindings } from "@/lib/server/cloudflare";
import { fail, ok, toErrorResponse } from "@/lib/server/http";

/**
 * POST /api/admin/setup-key — one-time password installation.
 *
 * Exists only while the SETUP_TOKEN Worker secret is set: the caller must
 * present it in x-setup-token, and the new password in x-admin-key. Only
 * the password's SHA-256 hash is stored (D1 admin_settings); the password
 * itself is never logged or returned. Delete the SETUP_TOKEN secret after
 * setup and this route answers 404 again.
 */
export async function POST(request: Request): Promise<Response> {
  try {
    const env = await cloudflareBindings();
    const setupToken = env?.SETUP_TOKEN ?? "";
    if (!setupToken) return fail("not found", 404);
    const presented = request.headers.get("x-setup-token") ?? "";
    if (!keysEqual(presented, setupToken)) return fail("forbidden", 403);
    const newKey = request.headers.get("x-admin-key") ?? "";
    if (newKey.length < 8) return fail("口令至少 8 位", 400);
    await setAdminKeyHash(hashAdminKey(newKey));
    return ok({ configured: true });
  } catch (error) {
    return toErrorResponse(error, "POST /api/admin/setup-key");
  }
}
