import { afterEach, expect, spyOn, test } from "bun:test";
import { type Receipt, sofakitClient } from "../../qa/runner/adapters/sofakit.ts";
import type { VerificationProfile } from "../../qa/runner/core/plan.ts";

const ticket = {
  id: "ticket-1",
  receiptPath: "/verification/ticket-1/receipt",
  receiptToken: "receipt-token",
};
const receipt: Receipt = {
  id: "receipt-1",
  journey: "settings",
  outcome: "passed",
  observed: "2026-12-14T00:00:00Z",
  release: "v1",
  revision: "a".repeat(40),
  runnerRevision: "b".repeat(40),
  platform: "linux-x64",
  artifactSha256: "c".repeat(64),
  evidence: [{ url: "https://example.test/evidence", sha256: "d".repeat(64) }],
};
const profile: VerificationProfile = {
  id: "settings",
  version: "1",
  repo: "example/repo",
  journeys: [
    {
      id: "settings",
      platform: "linux-x64",
      triggers: ["manual"],
      budgetMinutes: 10,
      retry: { maxAttempts: 2, backoffSeconds: 300 },
    },
  ],
};
const client = () =>
  sofakitClient({
    baseUrl: "https://broker.test",
    token: "admin-token",
    repo: "example/repo",
    workspace: "workspace-1",
  });
const reset = () => Object.assign(new Error("socket reset"), { code: "ECONNRESET" });
let transport: ReturnType<typeof spyOn> | undefined;
let sleep: ReturnType<typeof spyOn> | undefined;
afterEach(() => {
  transport?.mockRestore();
  sleep?.mockRestore();
});
function intercept(handler: (url: string, init: RequestInit) => Promise<Response>) {
  sleep = spyOn(Bun, "sleep").mockResolvedValue(undefined);
  transport = spyOn(globalThis, "fetch").mockImplementation((url, init) =>
    handler(String(url), init!),
  );
}

for (const loss of ["before delivery", "after acceptance", "while reading acknowledgement"]) {
  test(`bug #1451: receipt recovers from reset ${loss} with identical delivery`, async () => {
    const requests: { url: string; init: RequestInit }[] = [];
    const accepted = new Map<string, string>();
    intercept(async (url, init) => {
      requests.push({ url, init });
      if (loss === "before delivery" && requests.length === 1) throw reset();
      const body = String(init.body);
      accepted.set(JSON.parse(body).id, body);
      if (requests.length === 1) {
        if (loss === "after acceptance") throw new TypeError("fetch failed", { cause: reset() });
        if (loss === "while reading acknowledgement")
          return new Response(
            new ReadableStream({
              start(controller) {
                controller.error(reset());
              },
            }),
          );
      }
      return Response.json({ state: "verified" });
    });
    expect(await client().submitReceipt(ticket, receipt)).toBe("verified");
    expect(requests).toHaveLength(2);
    expect(requests[0]).toEqual(requests[1]);
    expect(requests[0]?.url).toBe("https://broker.test/verification/ticket-1/receipt");
    expect(requests[0]?.init).toEqual({
      method: "POST",
      headers: {
        authorization: "Bearer receipt-token",
        "content-type": "application/json",
        "x-sofakit-workspace": "workspace-1",
      },
      body: JSON.stringify(receipt),
    });
    expect(accepted.size).toBe(1);
    expect(accepted.get("receipt-1")).toBe(JSON.stringify(receipt));
    expect(sleep).toHaveBeenCalledWith(5000);
  });
}

test("bug #1451: persistent resets stop after three attempts and preserve final error", async () => {
  const errors = [reset(), reset(), reset()];
  let attempts = 0;
  intercept(async () => {
    throw errors[attempts++];
  });
  await expect(client().submitReceipt(ticket, receipt)).rejects.toBe(errors[2]);
  expect(attempts).toBe(3);
  expect(sleep).toHaveBeenCalledTimes(2);
});

for (const status of [400, 401, 403, 409, 422]) {
  test(`permanent receipt rejection ${status} is not retried`, async () => {
    intercept(async () => new Response("rejected", { status }));
    await expect(client().submitReceipt(ticket, receipt)).rejects.toThrow(
      `answered ${status}: rejected`,
    );
    expect(transport).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });
}
for (const error of [
  new TypeError("invalid URL"),
  Object.assign(new Error("certificate expired"), { code: "CERT_HAS_EXPIRED" }),
  new DOMException("aborted", "AbortError"),
]) {
  test(`non-reset error is preserved: ${error.message}`, async () => {
    intercept(async () => {
      throw error;
    });
    await expect(client().submitReceipt(ticket, receipt)).rejects.toBe(error);
    expect(transport).toHaveBeenCalledTimes(1);
  });
}
for (const operation of ["initial", "retest", "handoff", "tool"]) {
  test(`transport resets do not retry ${operation} POST`, async () => {
    const error = reset();
    intercept(async () => {
      throw error;
    });
    const broker = client();
    const result =
      operation === "initial"
        ? broker.openInitial(profile, "manual", "1", receipt)
        : operation === "retest"
          ? broker.openRetest(profile, "manual", "1", receipt, {
              number: 1,
              finding: "finding",
              fixRevision: "fix",
            })
          : operation === "handoff"
            ? broker.handOffRegression({
                id: "1",
                number: 1,
                receiptId: "receipt-1",
                revision: "fix",
              })
            : broker.callTool("tool", {});
    await expect(result).rejects.toBe(error);
    expect(transport).toHaveBeenCalledTimes(1);
  });
}
for (const status of [429, 503]) {
  test(`existing HTTP ${status} retries share the receipt attempt budget with resets`, async () => {
    let attempts = 0;
    intercept(async () => {
      attempts++;
      if (attempts === 1) return new Response("busy", { status });
      if (attempts === 2) throw reset();
      return Response.json({ state: "verified" });
    });
    expect(await client().submitReceipt(ticket, receipt)).toBe("verified");
    expect(attempts).toBe(3);
  });
}
