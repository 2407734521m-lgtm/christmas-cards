"use client";

import { useEffect, useRef, useState } from "react";
import { Music, Pause, Play, Search, X } from "lucide-react";
import { AUDIO_UPLOAD_ACCEPT } from "@/lib/audioUploadAccept";

interface MusicUploadProps {
  audioName: string | null;
  audioUrl: string | null;
  onChange(audio: { url: string; name: string } | null): void;
}

interface MusicTrack {
  id: string;
  name: string;
  artists: string;
  album: string;
}

interface MusicSearchPayload {
  success?: boolean;
  error?: string;
  data?: { tracks?: unknown };
}

function parseTracks(value: unknown): MusicTrack[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): MusicTrack[] => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const id = String(row.id ?? "");
    if (!/^\d+$/.test(id) || typeof row.name !== "string") return [];
    return [{
      id,
      name: row.name,
      artists: typeof row.artists === "string" ? row.artists : "未知歌手",
      album: typeof row.album === "string" ? row.album : "",
    }];
  });
}

/** Search songs or import a personal audio file for the card. */
export function MusicUpload({ audioName, audioUrl, onChange }: MusicUploadProps) {
  const [query, setQuery] = useState("");
  const [tracks, setTracks] = useState<MusicTrack[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const previewAudio = useRef<HTMLAudioElement | null>(null);

  const stopPreview = () => {
    const player = previewAudio.current;
    if (player) {
      player.pause();
      player.removeAttribute("src");
      player.load();
      player.onended = null;
      player.onerror = null;
      previewAudio.current = null;
    }
    setPlayingId(null);
  };

  useEffect(() => {
    return () => {
      const player = previewAudio.current;
      if (player) {
        player.pause();
        player.removeAttribute("src");
        player.onended = null;
        player.onerror = null;
      }
    };
  }, []);

  useEffect(() => {
    const term = query.trim();
    if (!term) {
      setTracks([]);
      setSearchError(null);
      setSearching(false);
      return;
    }

    const controller = new AbortController();
    setSearching(true);
    setSearchError(null);
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch("/api/music/search?q=" + encodeURIComponent(term), {
          signal: controller.signal,
          headers: { Accept: "application/json" },
        });
        const payload = await response.json() as MusicSearchPayload;
        if (!response.ok || payload.success !== true) {
          throw new Error(payload.error || "歌曲搜索暂时不可用");
        }
        setTracks(parseTracks(payload.data?.tracks));
      } catch (error) {
        if (controller.signal.aborted) return;
        setTracks([]);
        setSearchError(error instanceof Error ? error.message : "歌曲搜索失败，请稍后再试");
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 260);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const preview = async (source: string, identity: string) => {
    if (playingId === identity) {
      stopPreview();
      return;
    }
    stopPreview();
    setPreviewError(null);
    const player = new Audio(source);
    player.preload = "none";
    player.onended = () => {
      if (previewAudio.current === player) {
        previewAudio.current = null;
        setPlayingId(null);
      }
    };
    player.onerror = () => {
      if (previewAudio.current === player) {
        previewAudio.current = null;
        setPlayingId(null);
        setPreviewError("这首歌目前无法试听，可能受平台或版权限制");
      }
    };
    previewAudio.current = player;
    try {
      await player.play();
      if (previewAudio.current === player) setPlayingId(identity);
    } catch {
      if (previewAudio.current === player) {
        previewAudio.current = null;
        setPlayingId(null);
      }
      setPreviewError("试听失败，当前曲目可能不可播放");
    }
  };

  const useTrack = (track: MusicTrack) => {
    stopPreview();
    setPreviewError(null);
    const name = (track.name + " — " + track.artists).slice(0, 160);
    onChange({ url: "/api/music/url?id=" + encodeURIComponent(track.id), name });
  };

  const upload = async (file: File) => {
    stopPreview();
    setUploading(true);
    setUploadError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const response = await fetch("/api/upload", { method: "POST", body: form });
      const body = await response.json() as {
        success?: boolean;
        error?: string;
        data?: { url?: string };
      };
      if (!response.ok || body.success !== true || typeof body.data?.url !== "string") {
        throw new Error(body.error || "上传失败，请稍后再试");
      }
      onChange({ url: body.data.url, name: file.name.slice(0, 160) });
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "上传失败");
    } finally {
      setUploading(false);
    }
  };

  const selectedIdentity = "selected";
  return (
    <div className="space-y-4">
      {audioUrl && audioName && (
        <div className="rounded-xl border border-stone-200 bg-stone-50 p-3">
          <p className="mb-2 text-[11px] font-medium text-stone-500">已选中的音乐</p>
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              aria-label={playingId === selectedIdentity ? "暂停已选音乐" : "试听已选音乐"}
              onClick={() => void preview(audioUrl, selectedIdentity)}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-stone-700 ring-1 ring-stone-200 hover:bg-stone-100"
            >
              {playingId === selectedIdentity ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            </button>
            <Music className="h-4 w-4 shrink-0 text-stone-400" />
            <span className="min-w-0 flex-1 truncate text-xs text-stone-800">{audioName}</span>
            <button
              type="button"
              aria-label="移除音乐"
              onClick={() => {
                stopPreview();
                onChange(null);
              }}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-stone-400 hover:bg-white hover:text-red-600"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <p className="mt-2 text-[10px] text-stone-400">更换歌曲或导入新音频会替换当前选择</p>
        </div>
      )}

      <section className="space-y-2">
        <div>
          <h3 className="text-xs font-semibold text-stone-800">搜索歌曲</h3>
          <p className="mt-0.5 text-[11px] text-stone-400">输入歌名或歌手，不限圣诞歌曲</p>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <input
            type="search"
            value={query}
            maxLength={64}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索歌曲、歌手…"
            aria-label="搜索歌曲或歌手"
            className="h-10 w-full rounded-xl border border-stone-200 bg-white pl-9 pr-9 text-sm text-stone-800 outline-none transition placeholder:text-stone-400 focus:border-stone-400 focus:ring-2 focus:ring-stone-100"
          />
          {query && (
            <button
              type="button"
              aria-label="清空搜索"
              onClick={() => setQuery("")}
              className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-stone-400 hover:bg-stone-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        {searching && <p className="text-[11px] text-stone-400">正在搜索…</p>}
        {searchError && <p role="status" className="text-[11px] text-red-600">{searchError}</p>}
        {!searching && query.trim() && !searchError && tracks.length === 0 && (
          <p className="rounded-lg bg-stone-50 px-3 py-3 text-center text-[11px] text-stone-400">没有找到匹配歌曲</p>
        )}
        {tracks.length > 0 && (
          <ul className="max-h-64 space-y-1 overflow-y-auto overscroll-contain">
            {tracks.map((track) => {
              const identity = "track:" + track.id;
              const selected = audioUrl === "/api/music/url?id=" + track.id;
              return (
                <li key={track.id} className={"flex items-center gap-2 rounded-lg px-2 py-2 " + (selected ? "bg-stone-100" : "hover:bg-stone-50")}>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-stone-800">{track.name}</p>
                    <p className="mt-0.5 truncate text-[10px] text-stone-400">
                      {track.artists}{track.album ? " · " + track.album : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={(playingId === identity ? "暂停" : "试听") + track.name}
                    onClick={() => void preview("/api/music/url?id=" + encodeURIComponent(track.id), identity)}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-stone-600 hover:bg-white"
                  >
                    {playingId === identity ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => useTrack(track)}
                    className="shrink-0 rounded-lg bg-white px-2.5 py-1.5 text-[11px] text-stone-700 ring-1 ring-stone-200 hover:bg-stone-100"
                  >
                    {selected ? "已选" : "选用"}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {previewError && <p role="status" className="text-[11px] text-red-600">{previewError}</p>}

      <section className="space-y-2 border-t border-stone-100 pt-4">
        <div>
          <h3 className="text-xs font-semibold text-stone-800">导入本地音频</h3>
          <p className="mt-0.5 text-[11px] text-stone-400">支持 MP3、M4A、AAC、WAV、OGG、FLAC 等，最大 15 MB</p>
        </div>
        <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-stone-300 px-3 py-3 text-xs text-stone-600 transition hover:border-stone-400 hover:bg-stone-50">
          <Music className="h-4 w-4" />
          {uploading ? "正在上传…" : "从手机或设备选择音频"}
          <input
            type="file"
            accept={AUDIO_UPLOAD_ACCEPT}
            className="hidden"
            disabled={uploading}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void upload(file);
              event.target.value = "";
            }}
          />
        </label>
        {uploadError && <p role="status" className="text-[11px] text-red-600">{uploadError}</p>}
      </section>

      <p className="text-[10px] leading-5 text-stone-400">
        搜索结果不代表一定能播放；受平台会员或版权限制的曲目不会被解锁。也可以导入自己有权使用的音频。
      </p>
    </div>
  );
}
