import { cardToGoogleCard } from "@chat-adapter/gchat";
import { createRemoteJWKSet, jwtVerify } from "jose";
import type { CardView } from "../../conversations/public/elicitation.ts";
import { logger } from "../../logging/index.ts";
import { renderCard } from "../adapters/chat-sdk/cards.ts";
import { channelFeatures, supports } from "../adapters/chat-sdk/features.ts";
import type { GatewayBinding } from "../adapters/chat-sdk/gateway.ts";
import { formatChatText } from "../format/outbound-format.ts";
import type { ChannelGateway, ChannelTarget, InboundContext, PostedMessage } from "../gateway.ts";
import { SLACK_DECISION_COPY } from "../i18n/slack-decisions.ts";
import { cardRef } from "../persistence/card-messages.ts";
import type { ChatDelivery, ChatEvent, ChatInteractionAction } from "../types.ts";
import { GoogleAuth, type GoogleAuthOptions } from "./auth.ts";

interface VerifiedEvent {
  platform: "google_chat";
  raw: unknown;
}

interface GoogleChatAdapterOptions extends GoogleAuthOptions {
  baseUrl: string;
  jwksUrl?: string;
  issuer?: string;
  audience?: string;
  endpointUrl?: string;
  binding?: GatewayBinding;
  cockpitLink?: (conversation_id: string) => string | undefined;
}

export class GoogleChatAdapter implements ChannelGateway {
  readonly platform = "google_chat" as const;
  readonly features = channelFeatures("google_chat");
  private readonly auth: GoogleAuth;
  private readonly opts: GoogleChatAdapterOptions;
  private readonly jwks: ReturnType<typeof createRemoteJWKSet> | null;

  constructor(opts: GoogleChatAdapterOptions) {
    this.opts = opts;
    this.auth = new GoogleAuth(opts);
    this.jwks = opts.jwksUrl ? createRemoteJWKSet(new URL(opts.jwksUrl)) : null;
  }

  async verify(req: Request): Promise<VerifiedEvent | null> {
    const body = await req.text();
    const authz = req.headers.get("authorization") ?? "";
    const m = authz.match(/^Bearer\s+(.+)$/i);
    if (!m) {
      logger.warn({
        module: "chat",
        action: "verify.rejected",
        msg: "google chat request missing Bearer authorization header",
        platform: "google_chat",
        reason: "missing_bearer",
      });
      return null;
    }
    if (!this.jwks) {
      try {
        return { platform: "google_chat", raw: JSON.parse(body) };
      } catch {
        return null;
      }
    }
    try {
      const verifyOpts: { issuer?: string; audience?: string } = {};
      verifyOpts.issuer = this.opts.issuer ?? "chat@system.gserviceaccount.com";
      if (this.opts.audience) verifyOpts.audience = this.opts.audience;
      await jwtVerify(m[1] ?? "", this.jwks, verifyOpts);
      return { platform: "google_chat", raw: JSON.parse(body) };
    } catch (err) {
      logger.warn({
        module: "chat",
        action: "verify.rejected",
        msg: "google chat jwt verification failed",
        platform: "google_chat",
        reason: "jwt_invalid",
        error: err instanceof Error ? err.message : String(err),
      });
      return null;
    }
  }

  async receive(ev: VerifiedEvent): Promise<ChatEvent> {
    const raw = ev.raw as Record<string, unknown>;
    const space = (raw.space as Record<string, unknown>) ?? {};
    const user = (raw.user as Record<string, unknown>) ?? {};
    const message = (raw.message as Record<string, unknown>) ?? {};
    const thread = (message.thread as Record<string, unknown>) ?? {};
    const text = typeof message.text === "string" ? message.text : "";

    const threadId =
      message.threadReply === true && typeof thread.name === "string" ? thread.name : undefined;

    const isDm = space.spaceType === "DIRECT_MESSAGE" || space.singleUserBotDm === true;

    const spaceDisplayName =
      typeof space.displayName === "string" && space.displayName.length > 0
        ? space.displayName
        : undefined;

    const messageName = typeof message.name === "string" ? message.name : "";
    const eventTime = typeof raw.eventTime === "string" ? raw.eventTime : "";
    const eventKey =
      raw.type === "MESSAGE" && messageName
        ? messageName
        : messageName || eventTime
          ? `${String(raw.type ?? "unknown")}:${eventTime}:${messageName || ((space.name as string) ?? "")}`
          : undefined;

    const common = (raw.common as Record<string, unknown>) ?? {};
    const isInteraction =
      raw.type === "CARD_CLICKED" ||
      raw.type === "SUBMIT_FORM" ||
      (typeof common.invokedFunction === "string" && common.formInputs !== undefined);

    if (isInteraction) {
      const commonParams =
        common.parameters && typeof common.parameters === "object"
          ? (common.parameters as Record<string, unknown>)
          : {};
      const action = (raw.action as Record<string, unknown>) ?? {};
      const listParams = (action.parameters as Array<Record<string, unknown>>) ?? [];
      const listParam = (key: string): string =>
        (listParams.find((p) => p.key === key)?.value as string) ?? "";
      const param = (key: string): string => {
        const value = commonParams[key];
        return typeof value === "string" && value.length > 0 ? value : listParam(key);
      };
      const actionId = param("actionId") || param("action_id");
      const valueParam =
        typeof commonParams.value === "string" && commonParams.value.length > 0
          ? commonParams.value
          : listParam("value");

      const interaction: ChatInteractionAction = { action_id: actionId, value: valueParam };

      return {
        platform: "google_chat",
        workspace_id: (space.name as string) ?? "",
        channel_id: (space.name as string) ?? "",
        ...(threadId ? { thread_id: threadId } : {}),
        user_id: (user.name as string) ?? "",
        kind: "interaction",
        interaction,
        ...(isDm ? { is_direct_message: true } : {}),
        ...(spaceDisplayName ? { space_display_name: spaceDisplayName } : {}),
        ...(eventKey ? { event_key: eventKey } : {}),
        raw: ev.raw,
      };
    }

    if (raw.type !== "MESSAGE") {
      const systemEvent =
        raw.type === "REMOVED_FROM_SPACE"
          ? "removed_from_space"
          : raw.type === "ADDED_TO_SPACE"
            ? "added_to_space"
            : String(raw.type ?? "unknown");
      return {
        platform: "google_chat",
        workspace_id: (space.name as string) ?? "",
        channel_id: (space.name as string) ?? "",
        user_id: (user.name as string) ?? "",
        kind: "system",
        system_event: systemEvent,
        ...(isDm ? { is_direct_message: true } : {}),
        ...(spaceDisplayName ? { space_display_name: spaceDisplayName } : {}),
        ...(eventKey ? { event_key: eventKey } : {}),
        raw: ev.raw,
      };
    }

    return {
      platform: "google_chat",
      workspace_id: (space.name as string) ?? "",
      channel_id: (space.name as string) ?? "",
      ...(threadId ? { thread_id: threadId } : {}),
      user_id: (user.name as string) ?? "",
      kind: text.startsWith("/") ? "slash_command" : "mention",
      text,
      ...(isDm ? { is_direct_message: true } : {}),
      ...(eventKey ? { event_key: eventKey } : {}),
      raw: ev.raw,
    };
  }

  private messagesPath(channelId: string): string {
    const name = channelId.startsWith("spaces/") ? channelId : `spaces/${channelId}`;
    return `/v1/${name}/messages`;
  }

  private async post(path: string, body: unknown): Promise<Response> {
    const token = await this.auth.getAccessToken();
    const f = this.opts.fetchImpl ?? fetch;
    return f(`${this.opts.baseUrl.replace(/\/$/, "")}${path}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
  }

  private async postMessage(
    channel_id: string,
    thread_id: string | undefined,
    body: Record<string, unknown>,
    label: string,
  ): Promise<{ platform_message_id: string }> {
    const threadName = thread_id
      ? thread_id.startsWith("spaces/")
        ? thread_id
        : `${channel_id}/threads/${thread_id}`
      : null;
    const basePath = this.messagesPath(channel_id);
    if (threadName) {
      const res = await this.post(`${basePath}?messageReplyOption=REPLY_MESSAGE_OR_FAIL`, {
        ...body,
        thread: { name: threadName },
      });
      if (res.ok) {
        const json = (await res.json()) as { name?: string };
        return { platform_message_id: json.name ?? "" };
      }
      if (res.status !== 404) throw new Error(`google_chat ${label} failed: ${res.status}`);
    }
    const res = await this.post(basePath, body);
    if (!res.ok) throw new Error(`google_chat ${label} failed: ${res.status}`);
    const json = (await res.json()) as { name?: string };
    return { platform_message_id: json.name ?? "" };
  }

  async send(delivery: ChatDelivery): Promise<{ platform_message_id: string }> {
    const viewer =
      delivery.kind === "ephemeral" && delivery.user_id?.startsWith("users/")
        ? { privateMessageViewer: { name: delivery.user_id } }
        : {};
    return this.postMessage(
      delivery.channel_id,
      delivery.thread_id,
      delivery.card
        ? {
            ...viewer,
            text: formatChatText("google_chat", delivery.text ?? ""),
            cardsV2: [
              {
                cardId: "subkit_notice",
                card: cardToGoogleCard(delivery.card, this.opts.endpointUrl ?? "").card,
              },
            ],
          }
        : { ...viewer, text: formatChatText("google_chat", delivery.text ?? "") },
      "send",
    );
  }

  async update(delivery: ChatDelivery, platform_message_id: string): Promise<void> {
    await this.patch(platform_message_id, "text", { text: delivery.text ?? "" });
  }

  private async patch(platform_message_id: string, mask: string, body: unknown): Promise<void> {
    const token = await this.auth.getAccessToken();
    const f = this.opts.fetchImpl ?? fetch;
    const res = await f(
      `${this.opts.baseUrl.replace(/\/$/, "")}/v1/${platform_message_id
        .split("/")
        .map(encodeURIComponent)
        .join("/")}?updateMask=${mask}`,
      {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      },
    );
    if (!res.ok) throw new Error(`google_chat update failed: ${res.status}`);
  }

  async ingest(request: Request, context: InboundContext): Promise<Response> {
    const verified = await this.verify(request);
    if (!verified) return Response.json({ error: "bad_signature" }, { status: 401 });
    const event = await this.receive(verified);
    const traffic = context.traffic_class;
    await context.enqueue(
      traffic && traffic !== "organic" ? { ...event, traffic_class: traffic } : event,
    );
    return Response.json({ ok: true });
  }

  private cardsV2(card: CardView) {
    const binding = this.opts.binding;
    const locale = binding?.locale ?? "en";
    const { element, text } = renderCard(card, {
      channel: "gchat",
      locale,
      decisions: SLACK_DECISION_COPY[locale],
      ref: cardRef(card.id),
      link: this.opts.cockpitLink?.(card.conversation_id),
      modals: supports(this.features, "modals"),
    });
    const google = cardToGoogleCard(element, this.opts.endpointUrl ?? "");
    return { text, cardsV2: [{ cardId: `subkit_${cardRef(card.id)}`, card: google.card }] };
  }

  async postCard(target: ChannelTarget, card: CardView): Promise<PostedMessage> {
    const posted = await this.postMessage(
      target.channel_id,
      target.thread_id,
      this.cardsV2(card),
      "card",
    );
    return { ...posted, thread_id: target.channel_id };
  }

  async refreshCard(
    _thread_id: string,
    platform_message_id: string,
    card: CardView,
  ): Promise<void> {
    await this.patch(platform_message_id, "text,cardsV2", this.cardsV2(card));
  }
}
