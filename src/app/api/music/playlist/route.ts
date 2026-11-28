import { ok, toErrorResponse } from "@/lib/server/http";
import { getMusicPlaylist } from "@/lib/music/netease";

export async function GET(): Promise<Response> {
  try {
    return ok({ tracks: await getMusicPlaylist() });
  } catch (error) {
    return toErrorResponse(error, "GET /api/music/playlist");
  }
}
