import { randomUUID } from "node:crypto";
import type { Lock, QueueEntry, StateAdapter } from "chat";
import { type SQL, sql } from "drizzle-orm";
import type { Db, Executor } from "../../../db/index.ts";

export interface ChatStateScope {
  readonly tenant_id: string;
  readonly scope: string;
}

interface LockValue {
  readonly token: string;
}

const LOCK = "lock:";
const SUBSCRIPTION = "sub:";
const QUEUE = "queue:";

export class PgChatState implements StateAdapter {
  constructor(
    private readonly db: Db,
    readonly owner: ChatStateScope,
    private readonly now: () => number = Date.now,
  ) {}

  async connect(): Promise<void> {}

  async disconnect(): Promise<void> {}

  private at(): Date {
    return new Date(this.now());
  }

  private expiry(ttlMs: number | undefined): Date | null {
    return ttlMs === undefined || ttlMs <= 0 ? null : new Date(this.now() + ttlMs);
  }

  private where(key: string): SQL {
    return sql`tenant_id = ${this.owner.tenant_id} AND scope = ${this.owner.scope} AND key = ${key}`;
  }

  private live(): SQL {
    return sql`(expires_at IS NULL OR expires_at > ${this.at()})`;
  }

  private async rows<T>(exec: Executor, query: SQL): Promise<T[]> {
    const result = (await exec.execute(query)) as unknown as { rows: T[] };
    return result.rows;
  }

  private async read<T>(exec: Executor, key: string, lock = false): Promise<T | null> {
    const [row] = await this.rows<{ value: T }>(
      exec,
      sql`SELECT value FROM subkit.chat_sdk_state WHERE ${this.where(key)} AND ${this.live()}${
        lock ? sql` FOR UPDATE` : sql``
      }`,
    );
    return row ? row.value : null;
  }

  private async write(exec: Executor, key: string, value: unknown, expires: Date | null) {
    await exec.execute(sql`
      INSERT INTO subkit.chat_sdk_state (tenant_id, scope, key, value, expires_at, updated_at)
      VALUES (${this.owner.tenant_id}, ${this.owner.scope}, ${key}, ${JSON.stringify(value)}::jsonb, ${expires}, ${this.at()})
      ON CONFLICT (tenant_id, scope, key)
      DO UPDATE SET value = EXCLUDED.value, expires_at = EXCLUDED.expires_at, updated_at = EXCLUDED.updated_at`);
  }

  async get<T = unknown>(key: string): Promise<T | null> {
    return this.read<T>(this.db, key);
  }

  async set<T = unknown>(key: string, value: T, ttlMs?: number): Promise<void> {
    await this.write(this.db, key, value, this.expiry(ttlMs));
  }

  async setIfNotExists(key: string, value: unknown, ttlMs?: number): Promise<boolean> {
    const claimed = await this.rows<{ key: string }>(
      this.db,
      sql`
      INSERT INTO subkit.chat_sdk_state (tenant_id, scope, key, value, expires_at, updated_at)
      VALUES (${this.owner.tenant_id}, ${this.owner.scope}, ${key}, ${JSON.stringify(value)}::jsonb, ${this.expiry(ttlMs)}, ${this.at()})
      ON CONFLICT (tenant_id, scope, key)
      DO UPDATE SET value = EXCLUDED.value, expires_at = EXCLUDED.expires_at, updated_at = EXCLUDED.updated_at
      WHERE chat_sdk_state.expires_at IS NOT NULL AND chat_sdk_state.expires_at <= ${this.at()}
      RETURNING key`,
    );
    return claimed.length === 1;
  }

  async delete(key: string): Promise<void> {
    await this.db.execute(sql`DELETE FROM subkit.chat_sdk_state WHERE ${this.where(key)}`);
  }

  async appendToList(
    key: string,
    value: unknown,
    options?: { maxLength?: number; ttlMs?: number },
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      const list = (await this.read<unknown[]>(tx, key, true)) ?? [];
      const next = [...list, value];
      const max = options?.maxLength;
      await this.write(
        tx,
        key,
        max !== undefined && next.length > max ? next.slice(next.length - max) : next,
        this.expiry(options?.ttlMs),
      );
    });
  }

  async getList<T = unknown>(key: string): Promise<T[]> {
    return (await this.read<T[]>(this.db, key)) ?? [];
  }

  async subscribe(threadId: string): Promise<void> {
    await this.write(this.db, `${SUBSCRIPTION}${threadId}`, true, null);
  }

  async unsubscribe(threadId: string): Promise<void> {
    await this.delete(`${SUBSCRIPTION}${threadId}`);
  }

  async isSubscribed(threadId: string): Promise<boolean> {
    return (await this.read<boolean>(this.db, `${SUBSCRIPTION}${threadId}`)) === true;
  }

  async acquireLock(threadId: string, ttlMs: number): Promise<Lock | null> {
    const token = randomUUID();
    const value: LockValue = { token };
    const expiresAt = this.now() + ttlMs;
    return (await this.setIfNotExists(`${LOCK}${threadId}`, value, ttlMs))
      ? { threadId, token, expiresAt }
      : null;
  }

  async extendLock(lock: Lock, ttlMs: number): Promise<boolean> {
    const extended = await this.rows<{ key: string }>(
      this.db,
      sql`UPDATE subkit.chat_sdk_state SET expires_at = ${this.expiry(ttlMs)}, updated_at = ${this.at()}
        WHERE ${this.where(`${LOCK}${lock.threadId}`)} AND ${this.live()} AND value->>'token' = ${lock.token}
        RETURNING key`,
    );
    return extended.length === 1;
  }

  async releaseLock(lock: Lock): Promise<void> {
    await this.db.execute(
      sql`DELETE FROM subkit.chat_sdk_state WHERE ${this.where(`${LOCK}${lock.threadId}`)} AND value->>'token' = ${lock.token}`,
    );
  }

  async forceReleaseLock(threadId: string): Promise<void> {
    await this.delete(`${LOCK}${threadId}`);
  }

  async enqueue(threadId: string, entry: QueueEntry, maxSize: number): Promise<number> {
    return this.db.transaction(async (tx) => {
      const queue = (await this.read<QueueEntry[]>(tx, `${QUEUE}${threadId}`, true)) ?? [];
      const next = [...queue, entry];
      const kept = next.length > maxSize ? next.slice(next.length - maxSize) : next;
      await this.write(tx, `${QUEUE}${threadId}`, kept, null);
      return kept.length;
    });
  }

  async dequeue(threadId: string): Promise<QueueEntry | null> {
    return this.db.transaction(async (tx) => {
      const queue = (await this.read<QueueEntry[]>(tx, `${QUEUE}${threadId}`, true)) ?? [];
      const [head, ...rest] = queue;
      if (!head) return null;
      await this.write(tx, `${QUEUE}${threadId}`, rest, null);
      return head;
    });
  }

  async queueDepth(threadId: string): Promise<number> {
    return ((await this.read<QueueEntry[]>(this.db, `${QUEUE}${threadId}`)) ?? []).length;
  }
}

export async function pruneExpiredChatState(db: Executor, now: Date): Promise<number> {
  const pruned = (await db.execute(
    sql`DELETE FROM subkit.chat_sdk_state WHERE expires_at IS NOT NULL AND expires_at <= ${now.toISOString()}::timestamptz RETURNING key`,
  )) as unknown as { rows: unknown[] };
  return pruned.rows.length;
}
