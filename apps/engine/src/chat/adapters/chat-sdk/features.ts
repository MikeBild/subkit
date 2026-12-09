import type { MessagingChannel } from "@catalog/cards/fallback.ts";
import {
  type FeatureStatus,
  getFeatureSupport,
  type PlatformFeatureKey,
} from "@chat-adapter/catalog";
import type { InboundChatPlatform } from "../../types.ts";

export const CHANNEL_FEATURES = [
  "buttons",
  "linkButtons",
  "selectMenus",
  "tables",
  "charts",
  "fields",
  "modals",
  "slashCommands",
  "ephemeralMessages",
  "streaming",
  "editMessage",
  "addReactions",
  "typingIndicator",
  "fileUploads",
  "scheduledMessages",
] as const satisfies readonly PlatformFeatureKey[];

export type ChannelFeature = (typeof CHANNEL_FEATURES)[number];
export type ChannelFeatures = Readonly<Record<ChannelFeature, FeatureStatus>>;

export const SDK_ADAPTER = {
  slack: "slack",
  google_chat: "gchat",
  telegram: "telegram",
  teams: "teams",
} as const satisfies Record<InboundChatPlatform, string>;

export const CATALOG_CHANNEL = {
  slack: "slack",
  google_chat: "gchat",
  telegram: "telegram",
  teams: "slack",
} as const satisfies Record<InboundChatPlatform, MessagingChannel>;

export function channelFeatures(platform: InboundChatPlatform): ChannelFeatures {
  const slug = SDK_ADAPTER[platform];
  const status = (feature: ChannelFeature) => getFeatureSupport(slug, feature).status;
  return {
    buttons: status("buttons"),
    linkButtons: status("linkButtons"),
    selectMenus: status("selectMenus"),
    tables: status("tables"),
    charts: status("charts"),
    fields: status("fields"),
    modals: status("modals"),
    slashCommands: status("slashCommands"),
    ephemeralMessages: status("ephemeralMessages"),
    streaming: status("streaming"),
    editMessage: status("editMessage"),
    addReactions: status("addReactions"),
    typingIndicator: status("typingIndicator"),
    fileUploads: status("fileUploads"),
    scheduledMessages: status("scheduledMessages"),
  };
}

export function supports(features: ChannelFeatures | undefined, feature: ChannelFeature): boolean {
  return features?.[feature] === "yes";
}
