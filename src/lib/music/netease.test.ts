import { describe, expect, it, vi } from "vitest";
import { getMusicPlaylist, getMusicTrackUrl, searchMusic } from "./netease";

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("searchMusic", () => {
  it("maps public search results into safe card metadata", async () => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL) => jsonResponse({
      result: {
        songs: [{
          id: 35847388,
          name: "Hello",
          ar: [{ name: "Adele" }],
          al: { name: "Hello" },
        }],
      },
    }));

    await expect(searchMusic("  Hello ", fetcher)).resolves.toEqual([{
      id: 35847388,
      name: "Hello",
      artists: "Adele",
      album: "Hello",
    }]);
    expect(String(fetcher.mock.calls[0][0])).toContain("keywords=Hello");
  });

  it("ignores malformed song records", async () => {
    const fetcher = async () => jsonResponse({
      result: { songs: [
        { id: 0, name: "bad", ar: [], al: {} },
        { id: 3, name: "valid", ar: [], al: { name: "Album" } },
        { id: "4", name: "wrong type" },
      ] },
    });

    await expect(searchMusic("valid", fetcher)).resolves.toEqual([{
      id: 3,
      name: "valid",
      artists: "",
      album: "Album",
    }]);
  });

  it("returns an empty result when the upstream is unavailable", async () => {
    await expect(searchMusic("hello", async () => new Response("blocked", { status: 503 }))).resolves.toEqual([]);
    await expect(searchMusic(" ", async () => jsonResponse({}))).resolves.toEqual([]);
  });
});

describe("getMusicPlaylist", () => {
  it("keeps the existing public playlist endpoint shape", async () => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL) => jsonResponse({
      songs: [{ id: 12, name: "Song", ar: [{ name: "Artist" }], al: { name: "Album" } }],
    }));
    await expect(getMusicPlaylist(fetcher)).resolves.toHaveLength(1);
    expect(String(fetcher.mock.calls[0][0])).toContain("id=8288383507");
  });
});

describe("getMusicTrackUrl", () => {
  it("returns the platform-provided standard-quality URL over HTTPS", async () => {
    const fetcher = async () => jsonResponse({
      data: [{ code: 200, url: "http://audio.example.test/song.mp3" }],
    });
    await expect(getMusicTrackUrl(123, fetcher)).resolves.toBe("https://audio.example.test/song.mp3");
  });

  it("does not bypass tracks whose standard URL is unavailable", async () => {
    const fetcher = async () => jsonResponse({
      data: [{ code: 404, url: null }],
    });
    await expect(getMusicTrackUrl(123, fetcher)).resolves.toBeNull();
    await expect(getMusicTrackUrl(0, fetcher)).resolves.toBeNull();
  });
});
