import type { CardElement, StreamChunk } from "chat";
import type { CardView } from "../conversations/public/elicitation.ts";
import type { ChannelFeatures } from "./adapters/chat-sdk/features.ts";
import type { ChatDelivery, ChatEvent, ChatFile, ChatPlatform } from "./types.ts";

export interface ChannelTarget {
  readonly tenant_id: string;
  readonly workspace_id: string;
  readonly channel_id: string;
  readonly thread_id?: string | undefined;
}

export interface PostedMessage {
  readonly platform_message_id: string;
  readonly thread_id?: string | undefined;
}

export interface InboundContext {
  readonly enqueue: (event: ChatEvent) => Promise<void>;
  readonly traffic_class?: ChatEvent["traffic_class"];
}

export type Acknowledgement = "received" | "done" | "failed";

export interface OutboundFile {
  readonly filename: string;
  readonly content_type?: string | undefined;
  readonly bytes: Uint8Array;
}

export interface ChannelGateway {
  readonly platform: ChatPlatform;
  readonly features?: ChannelFeatures;
  ingest?(request: Request, context: InboundContext): Promise<Response>;
  send(delivery: ChatDelivery): Promise<PostedMessage>;
  update(delivery: ChatDelivery, platform_message_id: string): Promise<void>;
  postCard?(target: ChannelTarget, card: CardView): Promise<PostedMessage>;
  updateCard?(target: ChannelTarget, platform_message_id: string, card: CardView): Promise<void>;
  refreshCard?(thread_id: string, platform_message_id: string, card: CardView): Promise<void>;
  postElement?(target: ChannelTarget, element: CardElement, text: string): Promise<PostedMessage>;
  stream?(
    target: ChannelTarget,
    chunks: AsyncIterable<string | StreamChunk>,
  ): Promise<PostedMessage>;
  acknowledge?(
    target: ChannelTarget,
    platform_message_id: string,
    state: Acknowledgement,
  ): Promise<void>;
  typing?(target: ChannelTarget): Promise<void>;
  download?(file: ChatFile): Promise<Uint8Array>;
  postFiles?(target: ChannelTarget, files: OutboundFile[], text: string): Promise<PostedMessage>;
}
