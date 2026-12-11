import {
  matchQuery,
  partialMatchKey,
  type Query,
  type QueryClient,
  type QueryKey,
} from "@tanstack/react-query";

export const INVALIDATION_QUIET_MS = 450;
export const INVALIDATION_MAX_WAIT_MS = 2_000;

export interface InvalidationBatcher {
  schedule(keys: readonly QueryKey[]): void;
  now(keys: readonly QueryKey[]): Promise<void>;
  everything(): void;
  dispose(): void;
}

interface BatcherOptions {
  quietMs?: number;
  maxWaitMs?: number;
}

export function createInvalidationBatcher(
  client: QueryClient,
  options: BatcherOptions = {},
): InvalidationBatcher {
  const quietMs = options.quietMs ?? INVALIDATION_QUIET_MS;
  const maxWaitMs = options.maxWaitMs ?? INVALIDATION_MAX_WAIT_MS;
  const pending = new Map<string, QueryKey>();
  const prefixes = new Map<
    string,
    { key: QueryKey; excluded: QueryKey[]; deadline: number; timer: ReturnType<typeof setTimeout> }
  >();
  const clearPrefixes = () => {
    for (const entry of prefixes.values()) clearTimeout(entry.timer);
    prefixes.clear();
  };
  const dirty = new Set<Query>();
  let quietTimer: ReturnType<typeof setTimeout> | null = null;
  const maxTimers = new Map<string, ReturnType<typeof setTimeout>>();
  let unsubscribe: (() => void) | null = null;

  const clearTimers = () => {
    if (quietTimer !== null) clearTimeout(quietTimer);
    for (const timer of maxTimers.values()) clearTimeout(timer);
    quietTimer = null;
    maxTimers.clear();
  };

  const settleDirty = () => {
    for (const query of [...dirty]) {
      if (query.state.fetchStatus === "fetching") continue;
      dirty.delete(query);
      const id = query.queryHash;
      if (pending.has(id)) {
        const timer = maxTimers.get(id);
        if (timer !== undefined) clearTimeout(timer);
        maxTimers.set(
          id,
          setTimeout(() => flushKey(id), maxWaitMs),
        );
      }
      void client.invalidateQueries(
        { queryKey: query.queryKey, exact: true },
        { cancelRefetch: false },
      );
    }
    if (dirty.size === 0 && unsubscribe) {
      unsubscribe();
      unsubscribe = null;
    }
  };

  const markInFlight = (key: QueryKey | undefined) => {
    const fetching = client
      .getQueryCache()
      .findAll(
        key ? { queryKey: key, exact: true, fetchStatus: "fetching" } : { fetchStatus: "fetching" },
      );
    for (const query of fetching) dirty.add(query);
    if (dirty.size > 0 && !unsubscribe)
      unsubscribe = client.getQueryCache().subscribe((event) => {
        if (event.type === "updated" && dirty.has(event.query)) settleDirty();
        else if (event.type === "removed") dirty.delete(event.query);
      });
  };

  const refresh = (key: QueryKey | undefined) => {
    markInFlight(key);
    return client.invalidateQueries(key ? { queryKey: key, exact: true } : undefined, {
      cancelRefetch: false,
    });
  };

  const flushKey = (id: string) => {
    const key = pending.get(id);
    pending.delete(id);
    maxTimers.delete(id);
    if (pending.size === 0 && prefixes.size === 0) clearTimers();
    if (key) void refresh(key);
  };

  const flush = () => {
    clearTimers();
    clearPrefixes();
    const keys = [...pending.values()];
    pending.clear();
    for (const key of keys) void refresh(key);
  };

  const stopDiscovering = client.getQueryCache().subscribe((event) => {
    if (event.type !== "added") return;
    const deadlines = [...prefixes.values()]
      .filter(
        ({ key, excluded }) =>
          matchQuery({ queryKey: key }, event.query) &&
          !excluded.some((skip) => partialMatchKey(event.query.queryKey, skip)),
      )
      .map(({ deadline }) => deadline);
    if (deadlines.length === 0) return;
    const query = event.query;
    pending.set(query.queryHash, query.queryKey);
    if (!maxTimers.has(query.queryHash))
      maxTimers.set(
        query.queryHash,
        setTimeout(
          () => flushKey(query.queryHash),
          Math.max(0, Math.min(...deadlines) - Date.now()),
        ),
      );
  });

  return {
    schedule(keys) {
      if (keys.length === 0) return;
      for (const key of keys) {
        const prefixId = JSON.stringify(key);
        if (!prefixes.has(prefixId))
          prefixes.set(prefixId, {
            key,
            excluded: [],
            deadline: Date.now() + maxWaitMs,
            timer: setTimeout(() => prefixes.delete(prefixId), maxWaitMs),
          });
        const prefix = prefixes.get(prefixId);
        if (prefix) prefix.excluded = [];
        for (const query of client.getQueryCache().findAll({ queryKey: key })) {
          const id = query.queryHash;
          pending.set(id, query.queryKey);
          if (!maxTimers.has(id))
            maxTimers.set(
              id,
              setTimeout(() => flushKey(id), maxWaitMs),
            );
        }
      }
      if (quietTimer !== null) clearTimeout(quietTimer);
      quietTimer = setTimeout(flush, quietMs);
    },
    async now(keys) {
      for (const [id, entry] of prefixes) {
        if (keys.some((key) => partialMatchKey(entry.key, key))) {
          clearTimeout(entry.timer);
          prefixes.delete(id);
        } else {
          entry.excluded.push(...keys);
        }
      }
      for (const [id, pendingKey] of pending) {
        if (!keys.some((key) => partialMatchKey(pendingKey, key))) continue;
        pending.delete(id);
        const timer = maxTimers.get(id);
        if (timer !== undefined) clearTimeout(timer);
        maxTimers.delete(id);
      }
      for (const query of dirty) {
        if (keys.some((key) => matchQuery({ queryKey: key }, query))) dirty.delete(query);
      }
      if (pending.size === 0 && prefixes.size === 0) clearTimers();
      await Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
    },
    everything() {
      clearPrefixes();
      pending.clear();
      clearTimers();
      void refresh(undefined);
    },
    dispose() {
      stopDiscovering();
      clearPrefixes();
      pending.clear();
      clearTimers();
      dirty.clear();
      unsubscribe?.();
      unsubscribe = null;
    },
  };
}

const batchers = new WeakMap<QueryClient, InvalidationBatcher>();

export function invalidationBatcher(client: QueryClient): InvalidationBatcher {
  let batcher = batchers.get(client);
  if (!batcher) {
    batcher = createInvalidationBatcher(client);
    batchers.set(client, batcher);
  }
  return batcher;
}
