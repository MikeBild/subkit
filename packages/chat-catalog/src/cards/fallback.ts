import type { SubkitComponentName } from "../catalog/subkit.ts";
import type { CardKind } from "./kinds.ts";

export const CHANNELS = ["web", "slack", "gchat", "telegram"] as const;
export type Channel = (typeof CHANNELS)[number];
export type MessagingChannel = Exclude<Channel, "web">;

export const FALLBACK_LEVELS = ["native", "reduced", "text", "link"] as const;
export type FallbackLevel = (typeof FALLBACK_LEVELS)[number];

type Levels = Readonly<Record<Channel, FallbackLevel>>;

const everywhere = (level: FallbackLevel): Levels => ({
  web: "native",
  slack: level,
  gchat: level,
  telegram: level,
});

export const CARD_FALLBACK = {
  choice: { web: "native", slack: "native", gchat: "native", telegram: "reduced" },
  multi: everywhere("link"),
  form: everywhere("link"),
  approve: everywhere("native"),
  preview: { web: "native", slack: "native", gchat: "native", telegram: "text" },
  result: { web: "native", slack: "native", gchat: "native", telegram: "text" },
  status: everywhere("text"),
  explain: { web: "native", slack: "native", gchat: "native", telegram: "text" },
  "secret-once": everywhere("link"),
  support: everywhere("reduced"),
} as const satisfies Record<CardKind, Levels>;

export const COMPONENT_FALLBACK = {
  FlowDiagram: everywhere("text"),
  RunHistory: { web: "native", slack: "native", gchat: "text", telegram: "text" },
  DataTable: { web: "native", slack: "native", gchat: "text", telegram: "text" },
  Chart: { web: "native", slack: "native", gchat: "text", telegram: "text" },
  EffectChips: everywhere("text"),
  DiffChips: everywhere("text"),
  AuditTimeline: everywhere("text"),
  SecretOnce: everywhere("link"),
  ApprovalBar: everywhere("native"),
  McpApp: everywhere("link"),
  ResultView: { web: "native", slack: "native", gchat: "text", telegram: "text" },
  VaultItemView: everywhere("text"),
  StatTile: { web: "native", slack: "native", gchat: "native", telegram: "text" },
  StatRow: { web: "native", slack: "native", gchat: "native", telegram: "text" },
  Meter: everywhere("text"),
  MeterList: everywhere("text"),
  Sparkline: everywhere("text"),
  KindIcon: everywhere("text"),
  RoleIcon: everywhere("text"),
  StatusBadge: everywhere("text"),
  Graph: everywhere("text"),
  Timeline: { web: "native", slack: "native", gchat: "text", telegram: "text" },
  Dashboard: { web: "native", slack: "native", gchat: "text", telegram: "text" },
} as const satisfies Record<SubkitComponentName, Levels>;

export function cardFallback(kind: CardKind, channel: Channel): FallbackLevel {
  return CARD_FALLBACK[kind][channel];
}
