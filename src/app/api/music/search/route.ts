import { fail, ok, toErrorResponse } from "@/lib/server/http";
import { searchMusic } from "@/lib/music/netease";

export async function GET(request: Request): Promise<Response> {
  try {
    const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
    if (!query) return fail("请输入歌名或歌手", 400);
    if (query.length > 50) return fail("搜索词太长了", 400);

    return ok({ tracks: await searchMusic(query) });
  } catch (error) {
    return toErrorResponse(error, "GET /api/music/search");
  }
}
