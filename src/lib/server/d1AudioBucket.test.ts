import { describe, expect, it } from "vitest";
import type { D1StatementLike } from "@/lib/letter/repository";
import { createD1AudioBucket, D1_AUDIO_CHUNK_BYTES, type D1AudioDatabase } from "./d1AudioBucket";

function memoryDatabase(): D1AudioDatabase {
  const metadata = new Map<string, { size: number; content_type: string }>();
  const chunks = new Map<string, Map<number, Uint8Array>>();

  const db: D1AudioDatabase = {
    prepare(sql: string): D1StatementLike {
      let values: unknown[] = [];
      const statement: D1StatementLike = {
        bind(...args: unknown[]) {
          values = args;
          return statement;
        },
        async first<T>() {
          const key = String(values[0] ?? "");
          const row = metadata.get(key);
          if (!row) return null;
          if (sql.includes("content_type")) return row as T;
          return { size: row.size } as T;
        },
        async all<T>() {
          const key = String(values[0] ?? "");
          const start = Number(values[1] ?? 0);
          const end = Number(values[2] ?? -1);
          const stored = chunks.get(key);
          const results = stored
            ? Array.from(stored.entries())
                .filter(([index]) => index >= start && index <= end)
                .sort(([a], [b]) => a - b)
                .map(([chunk_index, data]) => ({ chunk_index, data }))
            : [];
          return { results: results as T[] };
        },
        async run() {
          const key = String(values[0] ?? "");
          if (sql.startsWith("INSERT INTO audio_uploads")) {
            metadata.set(key, { size: Number(values[1]), content_type: String(values[2]) });
          } else if (sql.startsWith("INSERT INTO audio_upload_chunks")) {
            const stored = chunks.get(key) ?? new Map<number, Uint8Array>();
            stored.set(Number(values[1]), new Uint8Array(values[2] as ArrayBuffer));
            chunks.set(key, stored);
          }
          return { meta: { changes: 1 } };
        },
      };
      return statement;
    },
    async batch(statements) {
      const results: unknown[] = [];
      for (const statement of statements) results.push(await statement.run());
      return results;
    },
  };
  return db;
}

describe("D1 audio bucket", () => {
  it("stores a multi-chunk audio file and serves only the requested byte range", async () => {
    const db = memoryDatabase();
    const bucket = createD1AudioBucket(db);
    const bytes = Uint8Array.from({ length: D1_AUDIO_CHUNK_BYTES + 19 }, (_, index) => index % 251);
    const data = bytes.slice().buffer as ArrayBuffer;

    await bucket.put("abcdefghijklmnop.mp3", data, { httpMetadata: { contentType: "audio/mpeg" } });
    expect(await bucket.head("abcdefghijklmnop.mp3")).toEqual({ size: bytes.byteLength });

    const part = await bucket.get("abcdefghijklmnop.mp3", {
      range: { offset: D1_AUDIO_CHUNK_BYTES - 5, length: 12 },
    });
    expect(part?.size).toBe(bytes.byteLength);
    expect(part?.httpMetadata?.contentType).toBe("audio/mpeg");
    const actual = new Uint8Array(await part!.arrayBuffer());
    expect(actual).toEqual(bytes.slice(D1_AUDIO_CHUNK_BYTES - 5, D1_AUDIO_CHUNK_BYTES + 7));
  });

  it("rejects a path-like key", async () => {
    const bucket = createD1AudioBucket(memoryDatabase());
    await expect(bucket.put("../../audio.mp3", new ArrayBuffer(3))).rejects.toThrow();
  });
});
