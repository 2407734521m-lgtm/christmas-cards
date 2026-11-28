import { fail, toErrorResponse } from "@/lib/server/http";
import { getMusicTrackUrl } from "@/lib/music/netease";

export async function GET(request: Request): Promise<Response> {
  try {
    const rawId = new URL(request.url).searchParams.get("id") ?? "";
    if (!/^\d+$/.test(rawId)) return fail("无效的歌曲", 400);

    const id = Number(rawId);
    if (!Number.isSafeInteger(id) || id <= 0) return fail("无效的歌曲", 400);

    const url = await getMusicTrackUrl(id);
    if (!url) return fail("这首歌暂时放不了", 404);

    return new Response(null, {
      status: 302,
      headers: {
        location: url,
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    return toErrorResponse(error, "GET /api/music/url");
  }
}
