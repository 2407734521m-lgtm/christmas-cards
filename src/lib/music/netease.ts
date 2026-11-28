const API_BASE = "https://music.qianzhi.pw/api/netease";
const REQUEST_TIMEOUT_MS = 15_000;
const PLAYLIST_ID = "8288383507";

type JsonFetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface MusicTrack {
  id: number;
  name: string;
  artists: string;
  album: string | null;
}

async function fetchJson(url: string, fetcher: JsonFetcher): Promise<unknown> {
  const response = await fetcher(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (!response.ok) return null;

  try {
    return await response.json();
  } catch {
    return null;
  }
}

function normalizeTracks(payload: unknown, location: "songs" | "result.songs"): MusicTrack[] {
  if (!payload || typeof payload !== "object") return [];
  const root = payload as Record<string, unknown>;
  const result = location === "result.songs" && root.result && typeof root.result === "object"
    ? root.result as Record<string, unknown>
    : root;
  const songs = result.songs;
  if (!Array.isArray(songs)) return [];

  return songs.flatMap((value): MusicTrack[] => {
    if (!value || typeof value !== "object") return [];
    const song = value as Record<string, unknown>;
    if (
      typeof song.id !== "number" ||
      !Number.isSafeInteger(song.id) ||
      song.id <= 0 ||
      typeof song.name !== "string" ||
      !song.name.trim()
    ) return [];

    const artists = Array.isArray(song.ar)
      ? song.ar
          .map((artist) => {
            if (!artist || typeof artist !== "object") return "";
            const name = (artist as Record<string, unknown>).name;
            return typeof name === "string" ? name : "";
          })
          .filter(Boolean)
          .join(" / ")
      : "";

    const albumInfo = song.al && typeof song.al === "object"
      ? (song.al as Record<string, unknown>).name
      : null;

    return [{
      id: song.id,
      name: song.name,
      artists,
      album: typeof albumInfo === "string" ? albumInfo : null,
    }];
  });
}

/** Search public catalog metadata; this does not unlock restricted audio. */
export async function searchMusic(query: string, fetcher: JsonFetcher = fetch): Promise<MusicTrack[]> {
  const term = query.trim();
  if (!term) return [];
  const url = API_BASE + "/cloudsearch?keywords=" + encodeURIComponent(term) + "&type=1&limit=20";
  return normalizeTracks(await fetchJson(url, fetcher), "result.songs");
}

/** Existing public selection playlist retained for compatibility. */
export async function getMusicPlaylist(fetcher: JsonFetcher = fetch): Promise<MusicTrack[]> {
  const url = API_BASE + "/playlist/track/all?id=" + PLAYLIST_ID + "&limit=250";
  return normalizeTracks(await fetchJson(url, fetcher), "songs");
}

/** Request the platform's standard-quality URL; unavailable/VIP-only tracks remain unavailable. */
export async function getMusicTrackUrl(trackId: number, fetcher: JsonFetcher = fetch): Promise<string | null> {
  if (!Number.isSafeInteger(trackId) || trackId <= 0) return null;

  const url = API_BASE + "/song/url/v1?id=" + trackId + "&level=standard";
  const payload = await fetchJson(url, fetcher);
  if (!payload || typeof payload !== "object") return null;

  const data = (payload as Record<string, unknown>).data;
  const row = Array.isArray(data) ? data[0] : null;
  if (!row || typeof row !== "object") return null;

  const result = row as Record<string, unknown>;
  if (result.code !== 200 || typeof result.url !== "string" || !result.url) return null;

  return result.url.replace(/^http:\/\//, "https://");
}
