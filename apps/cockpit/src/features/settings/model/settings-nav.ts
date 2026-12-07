import { apiAccessHref, connectorsHref, settingsHref } from "@/app/links";
import type { TranslationKey } from "@/lib/i18n";
import { type SettingAreaId, type SettingsAccess, visibleSettingAreas } from "./settings-areas";

export const SETTINGS_NAV_IDS = [
  "ai",
  "connectors",
  "channels",
  "profile",
  "notifications",
  "devices",
  "library",
  "files",
  "notes",
  "skills",
  "people",
  "rules",
  "usage",
  "workspace",
  "setup",
  "access",
  "privacy",
  "api",
  "operations",
  "help",
] as const;
export type SettingsNavId = (typeof SETTINGS_NAV_IDS)[number];

export type SettingsNavTarget =
  | { kind: "area"; area: SettingAreaId }
  | { kind: "route"; href: string; permission: string | null };

export const SETTINGS_NAV_TARGET = {
  ai: { kind: "area", area: "ai" },
  connectors: { kind: "route", href: connectorsHref(), permission: "connector:read" },
  channels: { kind: "area", area: "channels" },
  profile: { kind: "area", area: "profile" },
  notifications: { kind: "area", area: "notifications" },
  devices: { kind: "area", area: "devices" },
  library: { kind: "route", href: "/knowledge", permission: "knowledge:read" },
  files: { kind: "route", href: "/files", permission: "file:read" },
  notes: { kind: "route", href: "/notes", permission: null },
  skills: { kind: "route", href: "/skills", permission: "skill:read" },
  people: { kind: "area", area: "people" },
  rules: { kind: "area", area: "rules" },
  usage: { kind: "area", area: "usage" },
  workspace: { kind: "area", area: "workspace" },
  setup: { kind: "area", area: "setup" },
  access: { kind: "area", area: "access" },
  privacy: { kind: "area", area: "privacy" },
  api: { kind: "route", href: apiAccessHref(), permission: "api_key:read" },
  operations: { kind: "area", area: "operations" },
  help: { kind: "area", area: "help" },
} as const satisfies Record<SettingsNavId, SettingsNavTarget>;

export const SETTINGS_NAV_GROUPS = [
  {
    id: "connections",
    label: "settingsNav.group.connections",
    items: ["ai", "connectors", "channels"],
  },
  { id: "you", label: "settingsNav.group.you", items: ["profile", "notifications", "devices"] },
  {
    id: "knowledge",
    label: "settingsNav.group.knowledge",
    items: ["library", "files", "notes", "skills"],
  },
  { id: "team", label: "settingsNav.group.team", items: ["people", "rules", "usage"] },
  {
    id: "workspace",
    label: "settingsNav.group.workspace",
    items: ["workspace", "setup", "access", "privacy"],
  },
  { id: "developers", label: "settingsNav.group.developers", items: ["api", "operations"] },
  { id: "help", label: "settingsNav.group.help", items: ["help"] },
] as const satisfies readonly {
  id: string;
  label: TranslationKey;
  items: readonly SettingsNavId[];
}[];

export const SETTINGS_NAV_LABEL = {
  ai: "settingsNav.ai",
  connectors: "settingsNav.connectors",
  channels: "settingsNav.channels",
  profile: "settingsNav.profile",
  notifications: "settingsNav.notifications",
  devices: "settingsNav.devices",
  library: "settingsNav.library",
  files: "settingsNav.files",
  notes: "settingsNav.notes",
  skills: "settingsNav.skills",
  people: "settingsNav.people",
  rules: "settingsNav.rules",
  usage: "settingsNav.usage",
  workspace: "settingsNav.workspace",
  setup: "settingsNav.setup",
  access: "settingsNav.access",
  privacy: "settingsNav.privacy",
  api: "settingsNav.api",
  operations: "settingsNav.operations",
  help: "settingsNav.help",
} as const satisfies Record<SettingsNavId, TranslationKey>;

export function settingsNavHref(id: SettingsNavId): string {
  const target: SettingsNavTarget = SETTINGS_NAV_TARGET[id];
  return target.kind === "route" ? target.href : settingsHref(null, { area: target.area });
}

export function visibleSettingsNav(
  access: SettingsAccess,
  desktop = false,
): { id: string; label: TranslationKey; items: SettingsNavId[] }[] {
  const areas = new Set<SettingAreaId>(visibleSettingAreas(access, desktop));
  const shown = (id: SettingsNavId) => {
    const target: SettingsNavTarget = SETTINGS_NAV_TARGET[id];
    if (target.kind === "area") return areas.has(target.area);
    return target.permission === null || access.permissions.includes(target.permission);
  };
  return SETTINGS_NAV_GROUPS.map((group) => ({
    id: group.id,
    label: group.label,
    items: group.items.filter(shown),
  })).filter((group) => group.items.length > 0);
}
