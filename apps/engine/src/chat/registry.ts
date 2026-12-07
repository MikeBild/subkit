import type { ChannelGateway } from "./gateway.ts";
import type { ChatDelivery, ChatPlatform, OutboundSendResult } from "./types.ts";

interface GatewayKey {
  tenant_id: string;
  platform: ChatPlatform;
  workspace_id: string;
}

interface OutboundFallback {
  readonly platform: ChatPlatform;
  send(delivery: ChatDelivery): Promise<OutboundSendResult>;
}

function isGateway(value: OutboundFallback | ChannelGateway): value is ChannelGateway {
  return "ingest" in value && typeof value.ingest === "function";
}

function keyOf(k: GatewayKey): string {
  return `${k.tenant_id}::${k.platform}::${k.workspace_id}`;
}

export class ChatAdapterRegistry {
  private readonly gateways = new Map<string, ChannelGateway>();
  private readonly fallbackByPlatform = new Map<ChatPlatform, OutboundFallback | ChannelGateway>();
  private readonly inbound = new Map<string, ChannelGateway>();

  register(k: GatewayKey, gateway: ChannelGateway): void {
    this.gateways.set(keyOf(k), gateway);
  }

  registerInbound(platform: ChatPlatform, routing_key: string, gateway: ChannelGateway): void {
    this.inbound.set(`${platform}::${routing_key}`, gateway);
  }

  registerFallback(platform: ChatPlatform, gateway: OutboundFallback | ChannelGateway): void {
    this.fallbackByPlatform.set(platform, gateway);
  }

  unregister(k: GatewayKey): boolean {
    const gateway = this.gateways.get(keyOf(k));
    const removed = this.gateways.delete(keyOf(k));
    if (!gateway) return removed;
    for (const [key, value] of this.inbound) if (value === gateway) this.inbound.delete(key);
    if (this.fallbackByPlatform.get(k.platform) === gateway) {
      const replacement = [...this.gateways.values()].find((g) => g.platform === k.platform);
      if (replacement) this.fallbackByPlatform.set(k.platform, replacement);
      else this.fallbackByPlatform.delete(k.platform);
    }
    return removed;
  }

  get(k: GatewayKey): ChannelGateway | null {
    return this.gateways.get(keyOf(k)) ?? null;
  }

  getFallback(platform: ChatPlatform): OutboundFallback | ChannelGateway | null {
    return this.fallbackByPlatform.get(platform) ?? null;
  }

  findInbound(platform: ChatPlatform, routing_key: string | undefined): ChannelGateway | null {
    if (routing_key) {
      const routed = this.inbound.get(`${platform}::${routing_key}`);
      if (routed) return routed;
    }
    const fallback = this.fallbackByPlatform.get(platform);
    if (fallback && isGateway(fallback)) return fallback;
    for (const gateway of this.gateways.values())
      if (gateway.platform === platform && isGateway(gateway)) return gateway;
    return null;
  }

  clear(): void {
    this.gateways.clear();
    this.fallbackByPlatform.clear();
    this.inbound.clear();
  }
}
