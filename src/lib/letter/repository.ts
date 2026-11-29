import { nanoid } from "nanoid";
import type { ExpiryDays, Letter, LetterDraft, MaxOpenCount } from "./model";

/**
 * The slice of Cloudflare's D1 API the repository uses. Production passes
 * the real D1 binding; local dev and tests pass openSqliteD1().
 */
export interface D1StatementLike {
  bind(...values: unknown[]): D1StatementLike;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta: { changes: number } }>;
}

export interface D1Like {
  prepare(sql: string): D1StatementLike;
  exec(sql: string): Promise<unknown>;
}

export const LETTERS_SCHEMA_SQL = [
  "CREATE TABLE IF NOT EXISTS letters (",
  "  id TEXT PRIMARY KEY,",
  "  outbox_id TEXT NOT NULL,",
  "  deliver_at TEXT NOT NULL,",
  "  created_at TEXT NOT NULL,",
  "  opened_at TEXT,",
  "  recalled_at TEXT,",
  "  draft TEXT NOT NULL,",
  "  max_opens INTEGER,",
  "  open_count INTEGER NOT NULL DEFAULT 0,",
  "  expires_at TEXT",
  ");",
  "CREATE INDEX IF NOT EXISTS letters_outbox ON letters (outbox_id, created_at);",
  "CREATE TABLE IF NOT EXISTS letter_open_attempts (letter_id TEXT NOT NULL, request_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (letter_id, request_id));",
  "CREATE TRIGGER IF NOT EXISTS letter_open_attempts_increment AFTER INSERT ON letter_open_attempts BEGIN",
  "  UPDATE letters SET opened_at = COALESCE(opened_at, NEW.created_at), open_count = open_count + 1 WHERE id = NEW.letter_id;",
  "END;",
].join("\n");

export type LetterCreateInput = LetterDraft & {
  deliverAt: string;
  maxOpens?: MaxOpenCount;
  expiresInDays?: ExpiryDays;
};

export type OpenResult =
  | { ok: true; letter: Letter }
  | { ok: false; reason: "not-found" | "not-delivered" | "recalled" | "limit-reached" | "expired" };

export type RecallResult =
  | { ok: true; letter: Letter }
  | { ok: false; reason: "not-found" | "forbidden" | "already-delivered" | "opened" };

export interface LetterRepository {
  create(input: LetterCreateInput, outboxId: string | null, now: Date): Promise<Letter>;
  findById(id: string): Promise<Letter | null>;
  listByOutbox(outboxId: string): Promise<Letter[]>;
  markOpened(id: string, requestId: string, now: Date): Promise<OpenResult>;
  recall(id: string, outboxId: string, now: Date): Promise<RecallResult>;
}

interface Row {
  id: string;
  outbox_id: string;
  deliver_at: string;
  created_at: string;
  opened_at: string | null;
  recalled_at: string | null;
  draft: string;
  max_opens: number | null;
  open_count: number;
  expires_at: string | null;
}

const LETTER_ID_LENGTH = 12;
const OUTBOX_ID_LENGTH = 24;
const DAY_MS = 86_400_000;

function parseMaxOpenCount(value: number | null): MaxOpenCount {
  if (value === null) return null;
  if (value === 1 || value === 3 || value === 5 || value === 10) return value;
  throw new Error("Invalid max_opens value stored for letter");
}

function toLetter(row: Row): Letter {
  const draft = JSON.parse(row.draft) as LetterDraft;
  return {
    ...draft,
    id: row.id,
    outboxId: row.outbox_id,
    deliverAt: row.deliver_at,
    createdAt: row.created_at,
    openedAt: row.opened_at,
    recalledAt: row.recalled_at,
    openCount: row.open_count ?? 0,
    maxOpens: parseMaxOpenCount(row.max_opens ?? null),
    expiresAt: row.expires_at ?? null,
  };
}

function draftOf(input: LetterDraft): LetterDraft {
  return {
    templateId: input.templateId,
    paper: input.paper,
    envelopeColor: input.envelopeColor,
    seal: input.seal,
    recipientName: input.recipientName,
    elements: input.elements,
    audioUrl: input.audioUrl,
    audioName: input.audioName,
  };
}

export function createLetterRepository(db: D1Like): LetterRepository {
  const findById = async (id: string): Promise<Letter | null> => {
    const row = await db.prepare("SELECT * FROM letters WHERE id = ?").bind(id).first<Row>();
    return row ? toLetter(row) : null;
  };

  return {
    async create(input, outboxId, now) {
      const id = nanoid(LETTER_ID_LENGTH);
      const outbox = outboxId ?? nanoid(OUTBOX_ID_LENGTH);
      // A delivery time already behind us means now (clock skew, a slow send).
      const deliverAt = new Date(Math.max(new Date(input.deliverAt).getTime(), now.getTime())).toISOString();
      const maxOpens = input.maxOpens ?? null;
      const expiresAt = input.expiresInDays == null
        ? null
        : new Date(new Date(deliverAt).getTime() + input.expiresInDays * DAY_MS).toISOString();

      await db
        .prepare(
          "INSERT INTO letters (id, outbox_id, deliver_at, created_at, opened_at, recalled_at, draft, max_opens, open_count, expires_at) VALUES (?, ?, ?, ?, NULL, NULL, ?, ?, 0, ?)",
        )
        .bind(id, outbox, deliverAt, now.toISOString(), JSON.stringify(draftOf(input)), maxOpens, expiresAt)
        .run();
      const letter = await findById(id);
      if (!letter) throw new Error("letter vanished right after insert");
      return letter;
    },

    findById,

    async listByOutbox(outboxId) {
      const { results } = await db
        .prepare("SELECT * FROM letters WHERE outbox_id = ? ORDER BY created_at DESC")
        .bind(outboxId)
        .all<Row>();
      return results.map(toLetter);
    },

    async markOpened(id, requestId, now) {
      const letter = await findById(id);
      if (!letter) return { ok: false, reason: "not-found" };

      // A retry of the same browser action returns the previously authorized
      // result without consuming another view, even if the response was lost.
      const wasOpenedByThisRequest = await db
        .prepare("SELECT letter_id FROM letter_open_attempts WHERE letter_id = ? AND request_id = ?")
        .bind(id, requestId)
        .first<{ letter_id: string }>();
      if (wasOpenedByThisRequest) return { ok: true, letter };

      if (letter.recalledAt) return { ok: false, reason: "recalled" };
      if (new Date(letter.deliverAt).getTime() > now.getTime()) return { ok: false, reason: "not-delivered" };
      if (letter.expiresAt && new Date(letter.expiresAt).getTime() <= now.getTime()) {
        return { ok: false, reason: "expired" };
      }
      if (letter.maxOpens !== null && letter.openCount >= letter.maxOpens) {
        return { ok: false, reason: "limit-reached" };
      }

      // The INSERT and trigger increment are one atomic SQLite statement.
      // Eligibility is checked in the INSERT itself to prevent concurrent
      // requests from exceeding the configured open limit.
      const inserted = await db
        .prepare(
          "INSERT INTO letter_open_attempts (letter_id, request_id, created_at) SELECT id, ?, ? FROM letters WHERE id = ? AND recalled_at IS NULL AND deliver_at <= ? AND (expires_at IS NULL OR expires_at > ?) AND (max_opens IS NULL OR open_count < max_opens) ON CONFLICT(letter_id, request_id) DO NOTHING RETURNING letter_id",
        )
        .bind(requestId, now.toISOString(), id, now.toISOString(), now.toISOString())
        .first<{ letter_id: string }>();

      if (!inserted) {
        const duplicate = await db
          .prepare("SELECT letter_id FROM letter_open_attempts WHERE letter_id = ? AND request_id = ?")
          .bind(id, requestId)
          .first<{ letter_id: string }>();
        const latest = await findById(id);
        if (!latest) return { ok: false, reason: "not-found" };
        if (duplicate) return { ok: true, letter: latest };
        if (latest.recalledAt) return { ok: false, reason: "recalled" };
        if (new Date(latest.deliverAt).getTime() > now.getTime()) return { ok: false, reason: "not-delivered" };
        if (latest.expiresAt && new Date(latest.expiresAt).getTime() <= now.getTime()) {
          return { ok: false, reason: "expired" };
        }
        if (latest.maxOpens !== null && latest.openCount >= latest.maxOpens) {
          return { ok: false, reason: "limit-reached" };
        }
        return { ok: false, reason: "not-found" };
      }

      const updated = await findById(id);
      return updated ? { ok: true, letter: updated } : { ok: false, reason: "not-found" };
    },

    async recall(id, outboxId, now) {
      const letter = await findById(id);
      if (!letter) return { ok: false, reason: "not-found" };
      if (letter.outboxId !== outboxId) return { ok: false, reason: "forbidden" };

      // Delivery and first-open checks are part of the write itself.
      const update = await db
        .prepare(
          "UPDATE letters SET recalled_at = ? WHERE id = ? AND outbox_id = ? AND recalled_at IS NULL AND opened_at IS NULL AND deliver_at > ?",
        )
        .bind(now.toISOString(), id, outboxId, now.toISOString())
        .run();

      if (update.meta.changes === 0) {
        const latest = await findById(id);
        if (!latest) return { ok: false, reason: "not-found" };
        if (latest.outboxId !== outboxId) return { ok: false, reason: "forbidden" };
        if (latest.openedAt) return { ok: false, reason: "opened" };
        if (latest.recalledAt) return { ok: true, letter: latest };
        return { ok: false, reason: "already-delivered" };
      }

      const updated = await findById(id);
      return updated ? { ok: true, letter: updated } : { ok: false, reason: "not-found" };
    },
  };
}
