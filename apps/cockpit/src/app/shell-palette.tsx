import { useQuery } from "@tanstack/react-query";
import { useRouter, useRouterState } from "@tanstack/react-router";
import { useDebouncedValue } from "@ui/hooks/use-debounced-value";
import { CommandPalette, type PaletteGroup } from "@ui/organisms/command-palette";
import { Bot, GitBranch, type LucideIcon, MessageSquare, Settings } from "lucide-react";
import { useState } from "react";
import { apiCall } from "@/api/call";
import { OWN_CONVERSATIONS } from "@/api/client";
import { runsSheetSearch } from "@/features/runs";
import { visibleSettingAreas } from "@/features/settings";
import { useI18n } from "@/lib/i18n-context";
import {
  absolute,
  chatNewHref,
  conversationHref,
  settingsHref,
  taskHref,
  workflowHref,
} from "./links";
import { navigationTarget, visibleNavigation } from "./navigation";
import { useSession } from "./session";
import { type PaletteGroupId, type PaletteLink, paletteLinkGroups } from "./shell-palette-model";
import { reportProblem } from "./ui-provider";

const GROUP_ICON: Readonly<Partial<Record<PaletteGroupId, LucideIcon>>> = {
  workflows: GitBranch,
  agents: Bot,
  conversations: MessageSquare,
  settings: Settings,
};

const GROUP_LABEL = {
  recent: "palette.group.recent",
  pages: "palette.group.pages",
  workflows: "palette.group.workflows",
  agents: "palette.group.agents",
  conversations: "palette.group.conversations",
  settings: "palette.group.settings",
} as const satisfies Record<PaletteGroupId, string>;

export function ShellPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
}) {
  const { t } = useI18n();
  const session = useSession();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const q = useDebouncedValue(query.trim(), 200);
  const can = (permission: string) => session.permissions.includes(permission);
  const workflows = useQuery({
    queryKey: ["palette", "workflows", q],
    enabled: open && can("workflow:read"),
    queryFn: () =>
      apiCall("get", "/v1/workflows", {
        query: { limit: 8, sort: "updated_at", order: "desc", ...(q ? { q } : {}) },
      }),
  });
  const agents = useQuery({
    queryKey: ["palette", "agents", q],
    enabled: open && can("task:read"),
    queryFn: () =>
      apiCall("get", "/v1/tasks", {
        query: { limit: 8, sort: "updated_at", order: "desc", ...(q ? { q } : {}) },
      }),
  });
  const conversations = useQuery({
    queryKey: ["palette", "conversations", q],
    enabled: open && can("conversation:read"),
    queryFn: () =>
      apiCall("get", "/v1/conversations", {
        query: { ...OWN_CONVERSATIONS, limit: 8, ...(q ? { q } : {}) },
      }),
  });
  const location = useRouterState({ select: (state) => state.location });
  const pages: PaletteLink[] = [
    ...visibleNavigation(session.permissions).map((item) => ({
      id: `page:${item.id}`,
      label: t(item.labelKey),
      sub: t("palette.page"),
      href: navigationTarget(item),
    })),
    ...(can("execution:read")
      ? [
          {
            id: "page:runs",
            label: t("runs.all"),
            sub: t("palette.page"),
            href: `${location.pathname}${runsSheetSearch(location.searchStr, true)}`,
          },
        ]
      : []),
  ];
  const settings: PaletteLink[] = visibleSettingAreas({
    permissions: session.permissions,
    isOwner: session.principal.is_owner,
    origin: session.tenant.origin,
  }).map((area) => ({
    id: `setting:${area}`,
    label: t(`settings.area.${area}.title`),
    sub: t("palette.setting"),
    href: settingsHref(null, { area }),
  }));
  const close = (action: () => void) => () => {
    onOpenChange(false);
    setQuery("");
    action();
  };
  const go = (href: string) => {
    router.history.push(absolute(href));
    router.history.flush();
  };
  const { groups, recent } = paletteLinkGroups(
    {
      pages,
      settings,
      workflows: (workflows.data?.items ?? []).map((workflow) => ({
        id: workflow.id,
        name: workflow.name,
        category: workflow.category ?? null,
      })),
      agents: (agents.data?.items ?? []).map((agent) => ({
        id: agent.id,
        name: agent.name,
        category: agent.category ?? null,
      })),
      conversations: (conversations.data?.items ?? []).map((conversation) => ({
        id: conversation.id,
        title: conversation.title,
      })),
    },
    {
      workflow: t("palette.workflow"),
      agent: t("palette.agent"),
      conversation: t("palette.conversation"),
      untitled: t("chat.untitled"),
    },
    { workflow: workflowHref, agent: (id) => taskHref(id), conversation: conversationHref },
  );
  const toGroups = (source: typeof groups): PaletteGroup[] =>
    source.map((group) => ({
      id: group.id,
      label: t(GROUP_LABEL[group.id]),
      items: group.items.map((item) => ({
        id: item.id,
        label: item.label,
        sub: item.sub,
        icon: GROUP_ICON[group.id],
        onSelect: close(() => go(item.href)),
      })),
    }));
  return (
    <CommandPalette
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) setQuery("");
      }}
      query={query}
      onQueryChange={setQuery}
      groups={toGroups(groups)}
      recent={toGroups(recent)}
      onAsk={
        can("conversation:read")
          ? (text) => close(() => go(chatNewHref({ prompt: text })))()
          : undefined
      }
      onReport={(text) => close(() => reportProblem(text))()}
    />
  );
}
