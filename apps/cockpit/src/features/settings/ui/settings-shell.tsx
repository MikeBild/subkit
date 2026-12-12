import { useRouter } from "@tanstack/react-router";
import { SettingsLayout } from "@ui/templates/settings-layout";
import {
  Bell,
  BookOpen,
  CircleCheck,
  CircleHelp,
  Code,
  Coins,
  Folder,
  Laptop,
  Lock,
  type LucideIcon,
  MessageSquare,
  Package,
  Paintbrush,
  Paperclip,
  Plug,
  Shield,
  Sparkles,
  User,
  Users,
} from "lucide-react";
import { type ReactNode, useMemo } from "react";
import { absolute, settingsHref, usageHref } from "@/app/links";
import { useSession } from "@/app/session";
import { SectionHeading } from "@/components/cockpit/patterns";
import { useI18n } from "@/lib/i18n-context";
import { desktopSettingsBridge } from "../desktop-settings-model";
import type { SettingAreaId } from "../model/settings-areas";
import {
  SETTINGS_NAV_IDS,
  SETTINGS_NAV_LABEL,
  type SettingsNavId,
  settingsNavHref,
  visibleSettingsNav,
} from "../model/settings-nav";
import { ExpertLink } from "./settings-guided";

const NAV_ICON = {
  ai: Sparkles,
  connectors: Plug,
  channels: MessageSquare,
  profile: User,
  notifications: Bell,
  devices: Laptop,
  library: BookOpen,
  files: Folder,
  notes: Paperclip,
  skills: Sparkles,
  people: Users,
  rules: Shield,
  usage: Coins,
  workspace: Paintbrush,
  setup: CircleCheck,
  access: Lock,
  privacy: Shield,
  api: Code,
  operations: Package,
  help: CircleHelp,
} as const satisfies Record<SettingsNavId, LucideIcon>;

const EMPTY: ReadonlySet<SettingAreaId> = new Set();

function navIdOf(value: string): SettingsNavId | null {
  return SETTINGS_NAV_IDS.find((id) => id === value) ?? null;
}

function AreaMark({
  drafted,
  waiting,
  testId,
}: {
  drafted: boolean;
  waiting: boolean;
  testId: string;
}) {
  const { t } = useI18n();
  if (!drafted && !waiting) return null;
  return (
    <span
      className={
        drafted
          ? "size-1.5 shrink-0 rounded-full bg-foreground"
          : "size-1.5 shrink-0 rounded-full bg-warning"
      }
      data-testid={testId}
    >
      <span className="sr-only">
        {drafted ? t("settings.sectionHasDrafts") : t("settings.status.waiting")}
      </span>
    </span>
  );
}

export function UsageNote() {
  const { t } = useI18n();
  return (
    <p className="text-sm text-muted-foreground" data-testid="settings-usage-note">
      {t("settings.usage.note")}{" "}
      <a
        href={absolute(usageHref())}
        className="font-medium text-foreground underline-offset-2 hover:underline"
        data-testid="settings-usage-link"
      >
        {t("overview.action.openUsage")} →
      </a>
    </p>
  );
}

export type SettingsNavGroups = ReturnType<typeof visibleSettingsNav>;

export function SettingsNavFrame({
  active,
  groups,
  expert = false,
  drafted = EMPTY,
  attention = EMPTY,
  onNavigate,
  fill = false,
  children,
}: {
  active: SettingsNavId;
  groups: SettingsNavGroups;
  fill?: boolean;
  expert?: boolean;
  drafted?: ReadonlySet<SettingAreaId>;
  attention?: ReadonlySet<SettingAreaId>;
  onNavigate(href: string): void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const draftedIds: ReadonlySet<string> = drafted;
  const waitingIds: ReadonlySet<string> = attention;
  const marked = (id: SettingsNavId) =>
    draftedIds.has(id) || waitingIds.has(id) ? (
      <AreaMark
        drafted={draftedIds.has(id)}
        waiting={waitingIds.has(id)}
        testId={`settings-area-nav-mark-${id}`}
      />
    ) : undefined;
  return (
    <div
      className={fill ? "flex min-h-0 min-w-0 flex-1 flex-col" : "min-w-0"}
      data-testid="settings-shell"
      data-active={active}
    >
      <SettingsLayout
        fill={fill}
        testId="settings-area-nav"
        selectTestId="settings-area-select"
        navLabel={t("settings.level.areas")}
        active={active}
        onSelect={(value) => {
          const id = navIdOf(value);
          if (id) onNavigate(settingsNavHref(id));
        }}
        groups={groups.map((group) => ({
          id: group.id,
          label: t(group.label),
          items: group.items.map((id) => {
            const Icon = NAV_ICON[id];
            return {
              id,
              label: t(SETTINGS_NAV_LABEL[id]),
              icon: <Icon />,
              href: absolute(settingsNavHref(id)),
              mark: marked(id),
            };
          }),
        }))}
        footer={
          expert ? (
            <ExpertLink
              href={settingsHref(null, { all: true })}
              label={t("settings.all.title")}
              onNavigate={onNavigate}
              className="text-sm"
              testId="settings-area-nav-expert"
            />
          ) : undefined
        }
      >
        <SectionHeading className="sr-only">{t(SETTINGS_NAV_LABEL[active])}</SectionHeading>
        {children}
      </SettingsLayout>
    </div>
  );
}

export function SettingsShell({
  active,
  children,
}: {
  active: SettingsNavId;
  children: ReactNode;
}) {
  const router = useRouter();
  const { permissions, principal, tenant } = useSession();
  const desktop = desktopSettingsBridge() !== null;
  const groups = useMemo(
    () =>
      visibleSettingsNav(
        { permissions, isOwner: principal.is_owner, origin: tenant.origin },
        desktop,
      ),
    [permissions, principal.is_owner, tenant.origin, desktop],
  );
  return (
    <SettingsNavFrame
      active={active}
      groups={groups}
      fill
      onNavigate={(href) => router.history.push(absolute(href))}
    >
      {children}
    </SettingsNavFrame>
  );
}
