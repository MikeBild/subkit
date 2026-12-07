import { describe, expect, test } from "bun:test";
import { SdkError, SdkErrorCode } from "@modelcontextprotocol/client";
import type { Server } from "@modelcontextprotocol/server";
import {
  nativeElicitationSupport,
  nativeElicitationTransport,
} from "../transports/native-elicitation.ts";

function fakeServer(
  elicitation: Record<string, unknown> | undefined,
  request: () => Promise<unknown> = async () => ({ action: "accept", content: {} }),
  negotiated = "2025-11-25",
): { server: Server; calls: () => number } {
  let calls = 0;
  const server = {
    getNegotiatedProtocolVersion: () => negotiated,
    getClientCapabilities: () => (elicitation === undefined ? {} : { elicitation }),
    request: async () => {
      calls += 1;
      return await request();
    },
    createElicitationCompletionNotifier: () => async () => {},
  } as unknown as Server;
  return { server, calls: () => calls };
}

const formParams = {
  message: "Choose rollout",
  requestedSchema: { type: "object" as const, properties: {} },
};

describe("native MCP elicitation gate", () => {
  test("a client without the elicitation capability gets no native transport", () => {
    const { server } = fakeServer(undefined);
    expect(nativeElicitationSupport(server, "legacy")).toEqual({ form: false, url: false });
    expect(nativeElicitationTransport(server, "legacy")).toBeUndefined();
  });

  test("a 2026-07-28 session never sends elicitation/create, even when the client declares the capability", () => {
    const { server, calls } = fakeServer({ form: {}, url: {} });
    expect(nativeElicitationSupport(server, "2026-07-28")).toEqual({ form: false, url: false });
    expect(nativeElicitationTransport(server, "2026-07-28")).toBeUndefined();
    expect(calls()).toBe(0);
  });

  test("a session that negotiated 2026-07-28 gets no native transport, whatever the transport assumed", () => {
    const { server } = fakeServer({ form: {} }, undefined, "2026-07-28");
    expect(nativeElicitationTransport(server, undefined)).toBeUndefined();
  });

  test("a legacy session with the form capability gets a form transport", () => {
    const { server } = fakeServer({ form: {} });
    const transport = nativeElicitationTransport(server, "legacy");
    expect(transport?.elicitForm).toBeDefined();
    expect(transport?.elicitUrl).toBeUndefined();
  });

  test("an empty elicitation capability means form support", () => {
    const { server } = fakeServer({});
    expect(nativeElicitationSupport(server, undefined)).toEqual({ form: true, url: false });
  });

  test("once the protocol rejects elicitation/create, the session stops offering native delivery", async () => {
    const { server, calls } = fakeServer({ form: {} }, async () => {
      throw new SdkError(
        SdkErrorCode.MethodNotSupportedByProtocolVersion,
        "Method 'elicitation/create' is not supported by the negotiated protocol version (wire era 2026-07-28)",
      );
    });
    const transport = nativeElicitationTransport(server, "legacy");
    if (!transport?.elicitForm) throw new Error("expected a form transport");
    await expect(transport.elicitForm(formParams)).rejects.toThrow("not supported");
    expect(calls()).toBe(1);
    expect(nativeElicitationTransport(server, "legacy")).toBeUndefined();
  });

  test("a timeout does not disable native delivery for the session", async () => {
    const { server } = fakeServer({ form: {} }, async () => {
      throw new SdkError(SdkErrorCode.RequestTimeout, "timed out");
    });
    const transport = nativeElicitationTransport(server, "legacy");
    if (!transport?.elicitForm) throw new Error("expected a form transport");
    await expect(transport.elicitForm(formParams)).rejects.toThrow("timed out");
    expect(nativeElicitationTransport(server, "legacy")).toBeDefined();
  });
});
