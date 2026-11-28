import type { D1StatementLike } from "@/lib/letter/repository";
import type { R2Like } from "./uploadStore";

export const D1_AUDIO_CHUNK_BYTES = 512 * 1024;
const KEY_PATTERN = /^[A-Za-z0-9_-]{16}\\.(mp3|m4a|aac|wav|ogg|oga|webm|flac)$/;

export interface D1AudioDatabase {
  prepare(sql: string): D1StatementLike;
  batch?: (statements: D1StatementLike[]) => Promise<unknown[]>;
}

interface AudioChunkRow {
  chunk_index: number;
  data: unknown;
}

function asBytes(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  if (Array.isArray(value)) return Uint8Array.from(value as number[]);
  throw new Error("音频数据格式无效");
}

async function executeBatch(db: D1AudioDatabase, statements: D1StatementLike[]): Promise<void> {
  if (db.batch) {
    await db.batch(statements);
    return;
  }
  for (const statement of statements) await statement.run();
}

/**
 * D1-backed R2-compatible bucket used when the Worker has no AUDIO bucket.
 * Each 512 KiB chunk stays below D1's per-value size limits, and ranged reads
 * fetch only the chunks needed by the audio player.
 */
export function createD1AudioBucket(db: D1AudioDatabase): R2Like {
  return {
    async put(key, value, options) {
      if (!KEY_PATTERN.test(key)) throw new Error("invalid audio key");
      if (value.byteLength === 0 || value.byteLength > 15 * 1024 * 1024) {
        throw new Error("audio file size is invalid");
      }
      const contentType = options?.httpMetadata?.contentType ?? "application/octet-stream";
      const statements: D1StatementLike[] = [
        db.prepare("INSERT INTO audio_uploads (key, size, content_type) VALUES (?, ?, ?)")
          .bind(key, value.byteLength, contentType),
      ];
      for (let offset = 0, index = 0; offset < value.byteLength; offset += D1_AUDIO_CHUNK_BYTES, index += 1) {
        const chunk = value.slice(offset, Math.min(offset + D1_AUDIO_CHUNK_BYTES, value.byteLength));
        statements.push(
          db.prepare("INSERT INTO audio_upload_chunks (key, chunk_index, data) VALUES (?, ?, ?)")
            .bind(key, index, chunk),
        );
      }
      await executeBatch(db, statements);
    },

    async head(key) {
      if (!KEY_PATTERN.test(key)) return null;
      const row = await db.prepare("SELECT size FROM audio_uploads WHERE key = ?")
        .bind(key)
        .first<{ size: number }>();
      return row ? { size: Number(row.size) } : null;
    },

    async get(key, options) {
      if (!KEY_PATTERN.test(key)) return null;
      const meta = await db.prepare("SELECT size, content_type FROM audio_uploads WHERE key = ?")
        .bind(key)
        .first<{ size: number; content_type: string }>();
      if (!meta) return null;

      const size = Number(meta.size);
      const offset = options?.range ? Math.max(0, Math.trunc(options.range.offset)) : 0;
      const length = options?.range
        ? Math.min(Math.max(0, Math.trunc(options.range.length)), size - offset)
        : size;
      if (offset >= size || length <= 0) return null;

      const firstChunk = Math.floor(offset / D1_AUDIO_CHUNK_BYTES);
      const lastChunk = Math.floor((offset + length - 1) / D1_AUDIO_CHUNK_BYTES);
      const { results } = await db.prepare(
        "SELECT chunk_index, data FROM audio_upload_chunks WHERE key = ? AND chunk_index BETWEEN ? AND ? ORDER BY chunk_index",
      )
        .bind(key, firstChunk, lastChunk)
        .all<AudioChunkRow>();

      const output = new Uint8Array(length);
      let copied = 0;
      for (const row of results) {
        const chunk = asBytes(row.data);
        const chunkOffset = Number(row.chunk_index) * D1_AUDIO_CHUNK_BYTES;
        const from = Math.max(offset, chunkOffset);
        const to = Math.min(offset + length, chunkOffset + chunk.byteLength);
        if (to <= from) continue;
        const part = chunk.subarray(from - chunkOffset, to - chunkOffset);
        output.set(part, from - offset);
        copied += part.byteLength;
      }
      if (copied !== length) throw new Error("音频文件数据不完整");

      const body = output.buffer.slice(
        output.byteOffset,
        output.byteOffset + output.byteLength,
      ) as ArrayBuffer;
      return {
        size,
        httpMetadata: { contentType: meta.content_type || "application/octet-stream" },
        arrayBuffer: async () => body,
      };
    },
  };
}
