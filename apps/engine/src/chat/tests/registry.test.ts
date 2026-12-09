import { describe, expect, test } from "bun:test";
import type { ChannelGateway as ChatAdapter } from "../gateway.ts";
import { ChatAdapterRegistry } from "../registry.ts";
import type { ChatDelivery, ChatPlatform } from "../types.ts";

function makeFakeAdapter(platform: ChatPlatform = "slack"): ChatAdapter {
  return {
    platform,
    send: async (_: ChatDelivery) => ({ platform_message_id: "m" }),
    update: async () => {},
    ingest: async () => new Response(null),
  };
}

describe("ChatAdapterRegistry.unregister", () => {
  test("removing the fallback adapter re-promotes another adapter of the same platform", () => {
    const r = new ChatAdapterRegistry();
    const a = makeFakeAdapter();
    const b = makeFakeAdapter();
    r.register({ tenant_id: "t1", platform: "slack", workspace_id: "T_A" }, a);
    r.register({ tenant_id: "t2", platform: "slack", workspace_id: "T_B" }, b);
    r.registerFallback("slack", a);
    expect(r.findInbound("slack", undefined)).toBe(a);

    r.unregister({ tenant_id: "t1", platform: "slack", workspace_id: "T_A" });
    expect(r.findInbound("slack", undefined)).toBe(b);
  });

  test("removing the only adapter clears the fallback", () => {
    const r = new ChatAdapterRegistry();
    const a = makeFakeAdapter();
    r.register({ tenant_id: "t1", platform: "slack", workspace_id: "T_A" }, a);
    r.registerFallback("slack", a);
    expect(r.findInbound("slack", undefined)).toBe(a);

    r.unregister({ tenant_id: "t1", platform: "slack", workspace_id: "T_A" });
    expect(r.findInbound("slack", undefined)).toBeNull();
  });

  test("removing a non-fallback adapter leaves the fallback intact", () => {
    const r = new ChatAdapterRegistry();
    const a = makeFakeAdapter();
    const b = makeFakeAdapter();
    r.register({ tenant_id: "t1", platform: "slack", workspace_id: "T_A" }, a);
    r.register({ tenant_id: "t2", platform: "slack", workspace_id: "T_B" }, b);
    r.registerFallback("slack", a);

    r.unregister({ tenant_id: "t2", platform: "slack", workspace_id: "T_B" });
    expect(r.findInbound("slack", undefined)).toBe(a);
  });
});
