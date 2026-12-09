import { AsyncLocalStorage } from "node:async_hooks";
import type { MessagingChannel } from "@catalog/cards/fallback.ts";
import { channelLabels } from "@catalog/channels/labels.ts";
import {
  type ActionEvent,
  type Adapter,
  type AdapterPostableMessage,
  type Attachment,
  Chat,
  type Message,
  type ModalSubmitEvent,
  type SlashCommandEvent,
  type StateAdapter,
  type StreamChunk,
  type Thread,
} from "chat";
import { type CardView, currentCard } from "../../../conversations/public/elicitation.ts";
import type { Db } from "../../../db/index.ts";
import { errorFields, logger } from "../../../logging/index.ts";
import type {
  Acknowledgement,
  ChannelGateway,
  ChannelTarget,
  InboundContext,
  OutboundFile,
  PostedMessage,
} from "../../gateway.ts";
import { SLACK_DECISION_COPY } from "../../i18n/slack-decisions.ts";
import { cardByRef, cardRef } from "../../persistence/card-messages.ts";
import type { ChatDelivery, ChatEvent, ChatFile, InboundChatPlatform } from "../../types.ts";
import { cardOptions, FORM_ACTION_ID, FORM_MODAL_ID, formModal, renderCard } from "./cards.ts";
import { type ChannelFeatures, channelFeatures, supports } from "./features.ts";
import { chatSdkLogger } from "./logger.ts";

export const FORM_SUBMIT_ACTION_ID = "sk.form.submit";

export interface InboundAddress {
  readonly workspace_id: string;
  readonly channel_id: string;
  readonly thread_id?: string | undefined;
  readonly is_direct_message?: boolean | undefined;
  readonly space_display_name?: string | undefined;
}

export interface GatewayBinding {
  readonly tenant_id: string;
  readonly workspace_row_id: string | null;
  readonly locale: "de" | "en";
}

export interface PlatformCodec {
  readonly platform: InboundChatPlatform;
  readonly channel: MessagingChannel;
  readonly reactions: Readonly<Record<Acknowledgement, string>>;
  address(threadId: string, raw: unknown, userId: string): InboundAddress | null;
  threadId(target: ChannelTarget): string;
  eventKey(kind: "message" | "action" | "slash" | "modal", id: string, raw: unknown): string;
  intercept?(event: ChatEvent): Promise<boolean>;
  decide?(event: ActionEvent, address: InboundAddress): Promise<boolean>;
}

export interface ChatSdkGatewayOptions {
  readonly db: Db;
  readonly adapter: Adapter;
  readonly codec: PlatformCodec;
  readonly state: StateAdapter;
  readonly binding: GatewayBinding;
  readonly userName: string;
  readonly cockpitLink?: (conversation_id: string) => string | undefined;
}

const LEADING_MENTION = /^(<@[A-Za-z0-9]+>|@\S+)\s*/;

export class ChatSdkGateway implements ChannelGateway {
  readonly platform: InboundChatPlatform;
  readonly features: ChannelFeatures;
  readonly chat: Chat;
  private readonly requests = new AsyncLocalStorage<InboundContext>();

  constructor(private readonly opts: ChatSdkGatewayOptions) {
    this.platform = opts.codec.platform;
    this.features = channelFeatures(this.platform);
    this.chat = new Chat({
      adapters: { [opts.adapter.name]: opts.adapter },
      state: opts.state,
      userName: opts.userName,
      concurrency: "concurrent",
      logger: chatSdkLogger(),
    });
    this.chat.onNewMention((thread, message) => this.onMessage(thread, message));
    this.chat.onDirectMessage((thread, message) => this.onMessage(thread, message));
    this.chat.onSubscribedMessage((thread, message) => this.onMessage(thread, message));
    this.chat.onAction((event) => this.onAction(event));
    this.chat.onSlashCommand((event) => this.onSlash(event));
    this.chat.onModalSubmit(FORM_MODAL_ID, (event) => this.onModal(event));
  }

  get binding(): GatewayBinding {
    return this.opts.binding;
  }

  get adapter(): Adapter {
    return this.opts.adapter;
  }

  private initialized: Promise<void> | null = null;

  ready(): Promise<void> {
    this.initialized ??= this.chat.initialize().catch((error: unknown) => {
      this.initialized = null;
      throw error;
    });
    return this.initialized;
  }

  async ingest(request: Request, context: InboundContext): Promise<Response> {
    await this.ready();
    const webhook = this.chat.webhooks[this.opts.adapter.name];
    if (!webhook) throw new Error(`chat-sdk: no webhook for ${this.opts.adapter.name}`);
    const pending: Promise<unknown>[] = [];
    const response = await this.requests.run(context, () =>
      webhook(request, { waitUntil: (task) => pending.push(task) }),
    );
    await Promise.allSettled(pending);
    return response;
  }

  private async emit(event: ChatEvent): Promise<void> {
    const context = this.requests.getStore();
    if (!context) throw new Error("chat-sdk: inbound event outside a webhook request");
    if (this.opts.codec.intercept && (await this.opts.codec.intercept(event))) return;
    const traffic = context.traffic_class;
    await context.enqueue(
      traffic && traffic !== "organic" ? { ...event, traffic_class: traffic } : event,
    );
  }

  private async onMessage(thread: Thread, message: Message): Promise<void> {
    if (message.author.isMe || message.author.isBot === true) return;
    const address = this.opts.codec.address(thread.id, message.raw, message.author.userId);
    if (!address) return;
    await this.reactTo(thread.id, message.id, "received");
    const attachments = message.attachments.map(chatFile);
    await this.emit({
      platform: this.platform,
      ...address,
      user_id: message.author.userId,
      kind: "mention",
      message_id: message.id,
      text: message.text.replace(LEADING_MENTION, "").trim(),
      ...(attachments.length > 0 ? { attachments } : {}),
      event_key: this.opts.codec.eventKey("message", message.id, message.raw),
      raw: {},
    });
  }

  private async reactTo(threadId: string, messageId: string, state: Acknowledgement) {
    if (!supports(this.features, "addReactions")) return;
    const { reactions } = this.opts.codec;
    const adapter = this.opts.adapter;
    const steps =
      state === "received"
        ? [() => adapter.addReaction(threadId, messageId, reactions.received)]
        : [
            () => adapter.removeReaction(threadId, messageId, reactions.received),
            () =>
              adapter.removeReaction(
                threadId,
                messageId,
                reactions[state === "done" ? "failed" : "done"],
              ),
            () => adapter.addReaction(threadId, messageId, reactions[state]),
          ];
    for (const step of steps)
      await step().catch((error: unknown) =>
        logger.debug({
          module: "chat",
          action: "chat_sdk.reaction_failed",
          msg: "could not update the acknowledgement reaction",
          platform: this.platform,
          state,
          ...errorFields(error),
        }),
      );
  }

  private async onAction(event: ActionEvent): Promise<void> {
    const address = this.opts.codec.address(event.threadId, event.raw, event.user.userId);
    if (!address) return;
    if (this.opts.codec.decide && (await this.opts.codec.decide(event, address))) return;
    if (event.actionId === FORM_ACTION_ID && event.value) {
      await this.openForm(event, event.value);
      return;
    }
    await this.emit({
      platform: this.platform,
      ...address,
      user_id: event.user.userId,
      kind: "interaction",
      interaction: { action_id: event.actionId, ...(event.value ? { value: event.value } : {}) },
      event_key: this.opts.codec.eventKey(
        "action",
        event.triggerId ?? `${event.messageId}:${event.actionId}`,
        event.raw,
      ),
      raw: {},
    });
  }

  private async openForm(event: ActionEvent, ref: string): Promise<void> {
    const card = await this.cardOf(ref);
    if (card?.state !== "open") return;
    await event.openModal(formModal(card, ref, channelLabels(this.opts.binding.locale)));
  }

  private async onSlash(event: SlashCommandEvent): Promise<void> {
    const address = this.opts.codec.address(event.channel.id, event.raw, event.user.userId);
    if (!address) return;
    await this.emit({
      platform: this.platform,
      ...address,
      user_id: event.user.userId,
      kind: "slash_command",
      text: `${event.command} ${event.text}`.trim(),
      event_key: this.opts.codec.eventKey(
        "slash",
        event.triggerId ?? `${event.command}:${event.text}`,
        event.raw,
      ),
      raw: {},
    });
  }

  private async onModal(event: ModalSubmitEvent): Promise<undefined> {
    const ref = event.privateMetadata;
    const threadId = event.relatedThread?.id ?? "";
    const address = this.opts.codec.address(threadId, event.raw, event.user.userId);
    if (!ref || !address) return undefined;
    await this.emit({
      platform: this.platform,
      ...address,
      user_id: event.user.userId,
      kind: "interaction",
      interaction: { action_id: FORM_SUBMIT_ACTION_ID, value: ref, form_values: event.values },
      event_key: this.opts.codec.eventKey("modal", event.viewId, event.raw),
      raw: {},
    });
    return undefined;
  }

  async cardOf(ref: string): Promise<CardView | null> {
    const workspace_row_id = this.opts.binding.workspace_row_id;
    if (!workspace_row_id) return null;
    const found = await cardByRef(this.opts.db, {
      tenant_id: this.opts.binding.tenant_id,
      workspace_row_id,
      ref,
    });
    if (!found) return null;
    return currentCard(this.opts.db, {
      tenant_id: this.opts.binding.tenant_id,
      conversation_id: found.conversation_id,
      card_id: found.card_id,
    });
  }

  async optionsOf(ref: string) {
    const card = await this.cardOf(ref);
    return card ? cardOptions(card) : [];
  }

  private message(delivery: ChatDelivery): AdapterPostableMessage {
    if (delivery.card) return { card: delivery.card, fallbackText: delivery.text ?? "" };
    return { markdown: delivery.text ?? "" };
  }

  async send(delivery: ChatDelivery): Promise<PostedMessage> {
    await this.ready();
    const threadId = this.opts.codec.threadId(delivery);
    if (
      delivery.kind === "ephemeral" &&
      delivery.user_id &&
      supports(this.features, "ephemeralMessages")
    ) {
      const sent = await this.chat
        .thread(threadId)
        .postEphemeral(delivery.user_id, this.message(delivery), { fallbackToDM: true });
      if (sent) return { platform_message_id: sent.id, thread_id: sent.threadId };
    }
    const posted = await this.opts.adapter.postMessage(threadId, this.message(delivery));
    return { platform_message_id: posted.id, thread_id: threadId };
  }

  async update(delivery: ChatDelivery, platform_message_id: string): Promise<void> {
    await this.ready();
    await this.opts.adapter.editMessage(
      this.opts.codec.threadId(delivery),
      platform_message_id,
      this.message(delivery),
    );
  }

  private render(card: CardView) {
    return renderCard(card, {
      channel: this.opts.codec.channel,
      locale: this.opts.binding.locale,
      decisions: SLACK_DECISION_COPY[this.opts.binding.locale],
      ref: cardRef(card.id),
      link: this.opts.cockpitLink?.(card.conversation_id),
      modals: supports(this.features, "modals"),
    });
  }

  async postCard(target: ChannelTarget, card: CardView): Promise<PostedMessage> {
    await this.ready();
    const threadId = this.opts.codec.threadId(target);
    const { element, text } = this.render(card);
    const posted = await this.opts.adapter.postMessage(threadId, {
      card: element,
      fallbackText: text,
    });
    return { platform_message_id: posted.id, thread_id: threadId };
  }

  async updateCard(
    target: ChannelTarget,
    platform_message_id: string,
    card: CardView,
  ): Promise<void> {
    await this.refreshCard(this.opts.codec.threadId(target), platform_message_id, card);
  }

  async refreshCard(threadId: string, platform_message_id: string, card: CardView): Promise<void> {
    await this.ready();
    const { element, text } = this.render(card);
    await this.opts.adapter.editMessage(threadId, platform_message_id, {
      card: element,
      fallbackText: text,
    });
  }

  async stream(
    target: ChannelTarget,
    chunks: AsyncIterable<string | StreamChunk>,
  ): Promise<PostedMessage> {
    await this.ready();
    const threadId = this.opts.codec.threadId(target);
    const sent = await this.chat.thread(threadId).post(chunks);
    return { platform_message_id: sent.id, thread_id: threadId };
  }

  async acknowledge(
    target: ChannelTarget,
    platform_message_id: string,
    state: Acknowledgement,
  ): Promise<void> {
    await this.ready();
    await this.reactTo(this.opts.codec.threadId(target), platform_message_id, state);
  }

  async typing(target: ChannelTarget): Promise<void> {
    if (!supports(this.features, "typingIndicator")) return;
    await this.ready();
    await this.opts.adapter.startTyping(this.opts.codec.threadId(target));
  }

  async download(file: ChatFile): Promise<Uint8Array> {
    const attachment = { type: "file" as const, ...sdkAttachment(file) };
    const fetchData = this.opts.adapter.rehydrateAttachment?.(attachment).fetchData;
    if (!fetchData) throw new Error(`chat-sdk: ${this.platform} cannot download ${file.name}`);
    const data = await fetchData();
    return data instanceof ArrayBuffer
      ? new Uint8Array(data)
      : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }

  async postFiles(
    target: ChannelTarget,
    files: OutboundFile[],
    text: string,
  ): Promise<PostedMessage> {
    await this.ready();
    const threadId = this.opts.codec.threadId(target);
    const posted = await this.opts.adapter.postMessage(threadId, {
      markdown: text,
      files: files.map((file) => ({
        data: Buffer.from(file.bytes),
        filename: file.filename,
        ...(file.content_type ? { mimeType: file.content_type } : {}),
      })),
    });
    return { platform_message_id: posted.id, thread_id: threadId };
  }
}

function chatFile(attachment: Attachment): ChatFile {
  return {
    name: attachment.name ?? `${attachment.type}`,
    ...(attachment.mimeType ? { mime_type: attachment.mimeType } : {}),
    ...(attachment.size !== undefined ? { size: attachment.size } : {}),
    ...(attachment.url ? { url: attachment.url } : {}),
    ...(attachment.fetchMetadata ? { fetch_metadata: attachment.fetchMetadata } : {}),
  };
}

function sdkAttachment(file: ChatFile): Omit<Attachment, "type"> {
  return {
    name: file.name,
    ...(file.mime_type ? { mimeType: file.mime_type } : {}),
    ...(file.size !== undefined ? { size: file.size } : {}),
    ...(file.url ? { url: file.url } : {}),
    ...(file.fetch_metadata ? { fetchMetadata: file.fetch_metadata } : {}),
  };
}
