import { describe, expect, test } from "bun:test";
import {
  isRetryableRead,
  READ_RETRY_DEFAULT_WAIT_MS,
  READ_RETRY_MAX_WAIT_MS,
  readRetryDelayMs,
  waitForRetry,
  withReadRetry,
} from "./call-connector-read-retry.ts";

type Reply = { status: number; headers: Record<string, string>; body?: string };

function service(...replies: Reply[]) {
  let calls = 0;
  return {
    get calls() {
      return calls;
    },
    send: async (): Promise<Reply> => {
      const reply = replies[Math.min(calls, replies.length - 1)];
      calls += 1;
      if (!reply) throw new Error("no reply configured");
      return reply;
    },
  };
}

const instant = async () => true;
const ok: Reply = { status: 200, headers: {}, body: "ok" };

describe("which calls count as reads", () => {
  test.each([
    ["http", undefined, true],
    ["http", "GET", true],
    ["http", "get", true],
    ["http", "HEAD", true],
    ["http", "POST", false],
    ["http", "PUT", false],
    ["http", "PATCH", false],
    ["http", "DELETE", false],
    ["s3", "GET", true],
    ["s3", "HEAD", true],
    ["s3", "PUT", false],
    ["s3", "DELETE", false],
    ["postgres", "GET", false],
  ] as const)("%s %s → %p", (driver, method, expected) => {
    expect(isRetryableRead(driver, { method })).toBe(expected);
  });

  test.each([
    ["a query", { query: "query { viewer { id } }" }, true],
    ["a shorthand query", { query: "{ viewer { id } }" }, true],
    ["a stringified query", JSON.stringify({ query: "query Q { a }" }), true],
    ["a mutation", { query: "mutation { deleteIssue(id: 1) { ok } }" }, false],
    ["a subscription", { query: "subscription { events { id } }" }, false],
    ["a body without a query", { variables: {} }, false],
    ["no body", undefined, false],
    ["unreadable JSON", "{not json", false],
  ])("GraphQL with %s", (_name, body, expected) => {
    expect(isRetryableRead("graphql", { method: "POST", body })).toBe(expected);
  });
});

describe("how long to wait", () => {
  const now = Date.parse("2026-12-15T10:00:00Z");

  test.each([200, 201, 204, 400, 401, 403, 404, 409, 500, 501])(
    "status %p is returned as is",
    (status) => {
      expect(readRetryDelayMs(status, { "retry-after": "1" }, now)).toBeNull();
    },
  );

  test("a temporary refusal without Retry-After waits the default", () => {
    expect(readRetryDelayMs(429, {}, now)).toBe(READ_RETRY_DEFAULT_WAIT_MS);
    expect(readRetryDelayMs(503, {}, now)).toBe(READ_RETRY_DEFAULT_WAIT_MS);
    expect(readRetryDelayMs(502, {}, now)).toBe(READ_RETRY_DEFAULT_WAIT_MS);
    expect(readRetryDelayMs(504, {}, now)).toBe(READ_RETRY_DEFAULT_WAIT_MS);
  });

  test("Retry-After in seconds is honoured, in any header case", () => {
    expect(readRetryDelayMs(429, { "retry-after": "1" }, now)).toBe(1000);
    expect(readRetryDelayMs(503, { "Retry-After": "0.5" }, now)).toBe(500);
    expect(readRetryDelayMs(429, { "RETRY-AFTER": "0" }, now)).toBe(0);
  });

  test("Retry-After as an HTTP date is honoured", () => {
    const at = new Date(now + 1500).toUTCString();
    expect(readRetryDelayMs(429, { "retry-after": at }, now)).toBe(1000);
    const past = new Date(now - 60_000).toUTCString();
    expect(readRetryDelayMs(503, { "retry-after": past }, now)).toBe(0);
  });

  test("a wait longer than a chat turn allows is not retried", () => {
    expect(readRetryDelayMs(429, { "retry-after": "3" }, now)).toBeNull();
    expect(readRetryDelayMs(503, { "retry-after": "3600" }, now)).toBeNull();
    expect(
      readRetryDelayMs(429, { "retry-after": String(READ_RETRY_MAX_WAIT_MS / 1000) }, now),
    ).toBe(READ_RETRY_MAX_WAIT_MS);
  });

  test("an unreadable Retry-After falls back to the default", () => {
    expect(readRetryDelayMs(429, { "retry-after": "soon" }, now)).toBe(READ_RETRY_DEFAULT_WAIT_MS);
    expect(readRetryDelayMs(429, { "retry-after": "" }, now)).toBe(READ_RETRY_DEFAULT_WAIT_MS);
  });
});

describe("sending a read once more", () => {
  test("a read refused with 429 is sent exactly once more", async () => {
    const upstream = service({ status: 429, headers: {} }, ok, ok);
    const { result, retried } = await withReadRetry(upstream.send, {
      retryable: true,
      wait: instant,
    });
    expect(upstream.calls).toBe(2);
    expect(result.status).toBe(200);
    expect(retried?.status).toBe(429);
    expect(retried?.waited_ms).toBe(READ_RETRY_DEFAULT_WAIT_MS);
  });

  test("a read refused twice returns the second refusal and stops", async () => {
    const upstream = service({ status: 503, headers: {} }, { status: 503, headers: {} }, ok);
    const { result, retried } = await withReadRetry(upstream.send, {
      retryable: true,
      wait: instant,
    });
    expect(upstream.calls).toBe(2);
    expect(result.status).toBe(503);
    expect(retried?.status).toBe(503);
  });

  test("a write is never sent twice", async () => {
    const upstream = service({ status: 429, headers: {} }, ok);
    const { result, retried } = await withReadRetry(upstream.send, {
      retryable: false,
      wait: instant,
    });
    expect(upstream.calls).toBe(1);
    expect(result.status).toBe(429);
    expect(retried).toBeNull();
  });

  test.each([200, 404, 500])("status %p is not retried", async (status) => {
    const upstream = service({ status, headers: {} }, ok);
    await withReadRetry(upstream.send, { retryable: true, wait: instant });
    expect(upstream.calls).toBe(1);
  });

  test("a long Retry-After returns the refusal without waiting", async () => {
    const upstream = service({ status: 429, headers: { "retry-after": "30" } }, ok);
    let waited = false;
    const { result } = await withReadRetry(upstream.send, {
      retryable: true,
      wait: async () => {
        waited = true;
        return true;
      },
    });
    expect(waited).toBe(false);
    expect(upstream.calls).toBe(1);
    expect(result.status).toBe(429);
  });

  test("the retry waits what the service asked for", async () => {
    const upstream = service({ status: 429, headers: { "retry-after": "1" } }, ok);
    const waits: number[] = [];
    await withReadRetry(upstream.send, {
      retryable: true,
      wait: async (ms) => {
        waits.push(ms);
        return true;
      },
    });
    expect(waits).toEqual([1000]);
  });

  test.each([502, 504])("a read answered with %p is sent once more", async (status) => {
    const upstream = service({ status, headers: {} }, ok);
    const { result } = await withReadRetry(upstream.send, { retryable: true, wait: instant });
    expect(upstream.calls).toBe(2);
    expect(result.status).toBe(200);
  });

  test("a dropped connection is retried once for a read and never for a write", async () => {
    const sender = (drops: number) => {
      const state = { calls: 0 };
      const send = async (): Promise<Reply> => {
        state.calls += 1;
        if (state.calls <= drops)
          throw new Error("request failed", {
            cause: Object.assign(new Error("read"), { code: "ECONNRESET" }),
          });
        return ok;
      };
      return { state, send };
    };
    const read = sender(1);
    const { result, retried } = await withReadRetry(read.send, { retryable: true, wait: instant });
    expect(result.status).toBe(200);
    expect(retried?.status).toBe(0);
    const down = sender(9);
    await expect(withReadRetry(down.send, { retryable: true, wait: instant })).rejects.toThrow(
      "request failed",
    );
    expect(down.state.calls).toBe(2);
    const write = sender(1);
    await expect(withReadRetry(write.send, { retryable: false, wait: instant })).rejects.toThrow(
      "request failed",
    );
    expect(write.state.calls).toBe(1);
  });

  test("another thrown error is not retried", async () => {
    let calls = 0;
    const send = async (): Promise<Reply> => {
      calls += 1;
      throw new Error("address not allowed");
    };
    await expect(withReadRetry(send, { retryable: true, wait: instant })).rejects.toThrow(
      "address not allowed",
    );
    expect(calls).toBe(1);
  });

  test("an aborted turn does not send the retry", async () => {
    const upstream = service({ status: 429, headers: {} }, ok);
    const controller = new AbortController();
    const { result, retried } = await withReadRetry(upstream.send, {
      retryable: true,
      signal: controller.signal,
      wait: async () => {
        controller.abort();
        return true;
      },
    });
    expect(upstream.calls).toBe(1);
    expect(result.status).toBe(429);
    expect(retried).toBeNull();
  });

  test("the refused attempt is reported before the retry goes out", async () => {
    const order: string[] = [];
    const upstream = service({ status: 503, headers: {} }, ok);
    await withReadRetry(
      async () => {
        order.push(`send:${upstream.calls}`);
        return upstream.send();
      },
      {
        retryable: true,
        wait: instant,
        onRetry: (attempt) => {
          order.push(`audit:${attempt.status}`);
        },
      },
    );
    expect(order).toEqual(["send:0", "audit:503", "send:1"]);
  });

  test("a failing check before the retry stops it", async () => {
    const upstream = service({ status: 429, headers: {} }, ok);
    await expect(
      withReadRetry(upstream.send, {
        retryable: true,
        wait: instant,
        onRetry: () => {
          throw new Error("Workspace approval changed. Request a fresh decision.");
        },
      }),
    ).rejects.toThrow("approval changed");
    expect(upstream.calls).toBe(1);
  });

  test("latency of the refused attempt is measured", async () => {
    let clock = 1000;
    const { retried } = await withReadRetry(
      async () => {
        clock += 40;
        return { status: 429, headers: {} } as Reply;
      },
      { retryable: true, wait: instant, now: () => clock },
    );
    expect(retried?.latency_ms).toBe(40);
  });
});

describe("waiting", () => {
  test("resolves after the wait", async () => {
    expect(await waitForRetry(1)).toBe(true);
  });

  test("an already aborted signal does not wait", async () => {
    const controller = new AbortController();
    controller.abort();
    expect(await waitForRetry(10_000, controller.signal)).toBe(false);
  });

  test("an abort during the wait ends it at once", async () => {
    const controller = new AbortController();
    const pending = waitForRetry(10_000, controller.signal);
    controller.abort();
    expect(await pending).toBe(false);
  });
});
