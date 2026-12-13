import { afterAll, beforeAll, expect, test } from "bun:test";
import pg from "pg";
import { writeEvent } from "../../db/events.ts";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";
import { waitFor } from "../../test-helpers/determinism/wait.ts";
import { seedTenant } from "../../test-helpers/seed.ts";
import { PubSubEmitter } from "../emitter.ts";
import { getListener, PubSubListener, startListener, stopListener } from "../listener.ts";
import type { OutboxChannel } from "../types.ts";

let tdb: TestDb;
let tenantId: string;
const listenerApplicationName = "subkit-pubsub-lifecycle-listener";

function listenerUrl(): string {
  const url = new URL(tdb.url);
  url.searchParams.set("application_name", listenerApplicationName);
  return url.toString();
}

beforeAll(async () => {
  tdb = await createTestDb("pubsub-lifecycle");
  tenantId = (
    await seedTenant(tdb.db, { slug: "listener-lifecycle", display_name: "Listener lifecycle" })
  ).id;
});

afterAll(async () => {
  await tdb.cleanup();
});

async function listenerSessions(): Promise<Array<{ pid: number }>> {
  const result = await tdb.pool.query(
    "SELECT pid FROM pg_stat_activity WHERE datname = current_database() AND application_name = $1",
    [listenerApplicationName],
  );
  return result.rows;
}

test("stopping during catch-up closes the session and prevents late connection publication", async () => {
  await tdb.db.transaction((tx) =>
    writeEvent(tx, {
      tenant_id: tenantId,
      channel: "execution.status",
      type: "execution.started",
      payload: {},
    }),
  );
  const entered = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  const emitter = new PubSubEmitter();
  emitter.on("execution.status", async () => {
    entered.resolve();
    await released.promise;
  });
  const listener = new PubSubListener({
    connectionString: listenerUrl(),
    db: tdb.db,
    emitter,
    listenerId: "stop-during-catchup",
    channels: ["execution.status"],
  });
  const starting = listener.start();
  await entered.promise;
  const stopping = listener.stop();
  released.resolve();
  await Promise.all([starting, stopping]);
  expect(listener.isConnected()).toBe(false);
  expect(await listenerSessions()).toHaveLength(0);
});

test("a failed LISTEN closes its database session before start rejects", async () => {
  const listener = new PubSubListener({
    connectionString: listenerUrl(),
    db: tdb.db,
    listenerId: "failed-listen",
    channels: ['invalid"channel' as OutboxChannel],
  });
  await expect(listener.start()).rejects.toThrow();
  expect(listener.isConnected()).toBe(false);
  expect(await listenerSessions()).toHaveLength(0);
  await listener.stop();
});

test("a terminated listener reconnects and delivers committed events", async () => {
  const emitter = new PubSubEmitter();
  let received = false;
  emitter.on("execution.status", () => {
    received = true;
  });
  const listener = new PubSubListener({
    connectionString: listenerUrl(),
    db: tdb.db,
    emitter,
    listenerId: "terminated-listener",
    channels: ["execution.status"],
  });
  const control = new pg.Client({ connectionString: tdb.url });
  await control.connect();
  try {
    await listener.start();
    received = false;
    const sessions = await listenerSessions();
    expect(sessions).toHaveLength(1);
    const stopped = await tdb.pool.query(
      "SELECT pg_terminate_backend(pid) AS terminated FROM pg_stat_activity WHERE datname = current_database() AND application_name = $1 AND pid = $2",
      [listenerApplicationName, sessions[0]!.pid],
    );
    expect(stopped.rows).toEqual([{ terminated: true }]);
    expect((await control.query("SELECT 1 AS alive")).rows).toEqual([{ alive: 1 }]);
    await waitFor(() => !listener.isConnected(), { sleepMs: 10, label: "listener disconnect" });
    await tdb.db.transaction((tx) =>
      writeEvent(tx, {
        tenant_id: tenantId,
        channel: "execution.status",
        type: "execution.started",
        payload: {},
      }),
    );
    await waitFor(() => listener.isConnected() && received, {
      sleepMs: 10,
      label: "listener reconnect and replay",
    });
  } finally {
    await Promise.all([listener.stop(), control.end()]);
  }
  expect(listener.isConnected()).toBe(false);
});

test("a failed singleton start can be retried with a healthy listener", async () => {
  await expect(
    startListener({
      connectionString: listenerUrl(),
      db: tdb.db,
      channels: ['invalid"channel' as OutboxChannel],
    }),
  ).rejects.toThrow();
  expect(() => getListener()).toThrow("has not been started");
  try {
    const listener = await startListener({
      connectionString: listenerUrl(),
      db: tdb.db,
      channels: ["execution.status"],
    });
    expect(listener.isConnected()).toBe(true);
  } finally {
    await stopListener();
  }
});
