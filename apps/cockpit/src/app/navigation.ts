import {
  BarChart3,
  BookOpen,
  Bot,
  ClipboardList,
  FileText,
  GitBranch,
  Inbox,
  KeyRound,
  Lock,
  type LucideIcon,
  MessageSquare,
  NotebookPen,
  Plug,
  Settings,
  Sparkles,
} from "lucide-react";
import type { TranslationKey } from "@/lib/i18n";

export type NavigationPlace = "rail" | "quiet" | "header" | "settings";

export type NavigationId =
  | "overview"
  | "chat"
  | "intake"
  | "workflows"
  | "tasks"
  | "vault"
  | "audit"
  | "settings"
  | "notes"
  | "connectors"
  | "knowledge"
  | "skills"
  | "files"
  | "usage"
  | "apiAccess";

export interface NavigationItem {
  id: NavigationId;
  labelKey: TranslationKey;
  path: string;
  href?: string;
  permission: string | null;
  anyPermissions?: readonly string[];
  icon: LucideIcon;
  api: readonly string[];
  place: NavigationPlace;
  testId: string;
}

export const ATTENTION_READ_PERMISSIONS = [
  "conversation:read",
  "workflow:read",
  "stats:read",
  "connector:read",
  "connection:read",
  "settings:read",
  "skill:read",
  "intake:read",
] as const;

export const NAVIGATION: readonly NavigationItem[] = [
  {
    id: "chat",
    labelKey: "nav.chat",
    path: "/chat",
    permission: "conversation:read",
    icon: MessageSquare,
    api: ["GET /v1/conversations"],
    place: "rail",
    testId: "nav-chat",
  },
  {
    id: "intake",
    labelKey: "nav.inbox",
    path: "/intake",
    permission: "intake:read",
    icon: Inbox,
    api: ["GET /v1/attention", "GET /v1/intake/items"],
    place: "rail",
    testId: "nav-intake",
  },
  {
    id: "workflows",
    labelKey: "nav.workflows",
    path: "/workflows",
    permission: "workflow:read",
    icon: GitBranch,
    api: ["GET /v1/workflows", "GET /v1/connectors"],
    place: "rail",
    testId: "nav-workflows",
  },
  {
    id: "tasks",
    labelKey: "nav.tasks",
    path: "/tasks",
    permission: "task:read",
    icon: Bot,
    api: ["GET /v1/tasks"],
    place: "rail",
    testId: "nav-tasks",
  },
  {
    id: "vault",
    labelKey: "nav.vault",
    path: "/vault",
    permission: null,
    icon: Lock,
    api: ["GET /v1/vault/items"],
    place: "quiet",
    testId: "nav-vault",
  },
  {
    id: "audit",
    labelKey: "nav.audit",
    path: "/audit",
    permission: "audit:read",
    icon: ClipboardList,
    api: ["GET /v1/audit-log"],
    place: "quiet",
    testId: "nav-audit",
  },
  {
    id: "settings",
    labelKey: "nav.settings",
    path: "/settings",
    permission: null,
    icon: Settings,
    api: [
      "GET /v1/settings",
      "GET /v1/settings/catalog/models",
      "GET /v1/notifications/rules",
      "GET /v1/notifications/channels",
      "GET /v1/identity/users",
      "GET /v1/rbac/roles",
      "GET /v1/apps",
    ],
    place: "header",
    testId: "nav-settings",
  },
  {
    id: "connectors",
    labelKey: "nav.connectors",
    path: "/connectors",
    permission: "connector:read",
    icon: Plug,
    api: ["GET /v1/connectors", "GET /v1/workflows"],
    place: "settings",
    testId: "nav-connectors",
  },
  {
    id: "knowledge",
    labelKey: "nav.knowledgeSources",
    path: "/knowledge",
    permission: "knowledge:read",
    icon: BookOpen,
    api: ["GET /v1/knowledge-sources"],
    place: "settings",
    testId: "nav-knowledge",
  },
  {
    id: "skills",
    labelKey: "nav.skills",
    path: "/skills",
    permission: "skill:read",
    icon: Sparkles,
    api: ["GET /v1/skills", "GET /v1/skill-candidates"],
    place: "settings",
    testId: "nav-skills",
  },
  {
    id: "files",
    labelKey: "nav.files",
    path: "/files",
    permission: "file:read",
    icon: FileText,
    api: ["GET /v1/files"],
    place: "settings",
    testId: "nav-files",
  },
  {
    id: "notes",
    labelKey: "nav.notes",
    path: "/notes",
    permission: null,
    icon: NotebookPen,
    api: ["GET /v1/identity/me/notes"],
    place: "settings",
    testId: "nav-notes",
  },
  {
    id: "usage",
    labelKey: "nav.usage",
    path: "/usage",
    permission: "stats:read",
    icon: BarChart3,
    api: ["GET /v1/stats/executions"],
    place: "settings",
    testId: "nav-usage",
  },
  {
    id: "apiAccess",
    labelKey: "nav.apiAccess",
    path: "/api-access",
    permission: "api_key:read",
    anyPermissions: ["api_key:read", "mcp_oauth_client:read", "connection:read"],
    icon: KeyRound,
    api: ["GET /v1/identity/api-keys", "GET /v1/oauth/clients", "GET /v1/connections"],
    place: "settings",
    testId: "nav-api-access",
  },
] as const;

export const RAIL_SHORTCUT_COUNT = 4;

function allowedFor(permissions: readonly string[]) {
  const allowed = new Set(permissions);
  return (item: NavigationItem) =>
    item.anyPermissions
      ? item.anyPermissions.some((permission) => allowed.has(permission))
      : item.permission === null || allowed.has(item.permission);
}

export function visibleNavigation(permissions: readonly string[]): NavigationItem[] {
  return NAVIGATION.filter(allowedFor(permissions));
}

export function visibleRail(permissions: readonly string[]): NavigationItem[] {
  return visibleNavigation(permissions).filter(
    (item) => item.place === "rail" || item.place === "quiet",
  );
}

export function navigationVisible(permissions: readonly string[], path: string): boolean {
  return visibleNavigation(permissions).some((item) => item.path === path);
}

export function homePath(permissions: readonly string[]): string {
  return visibleRail(permissions)[0]?.path ?? "/settings";
}

const under = (pathname: string, path: string) =>
  pathname === path || pathname.startsWith(`${path}/`);

export function navigationItem(pathname: string, search = ""): NavigationItem | undefined {
  if (pathname === "/settings" && new URLSearchParams(search).get("area") === "vault")
    return NAVIGATION.find((item) => item.id === "vault");
  return NAVIGATION.find((item) => under(pathname, item.path));
}

export function settingsActive(item: NavigationItem | undefined): boolean {
  return item?.id === "settings" || item?.place === "settings";
}

export function navigationTarget(item: NavigationItem): string {
  return item.href ?? item.path;
}
