import { useQueryClient } from "@tanstack/react-query";
import { Outlet, useRouter, useRouterState } from "@tanstack/react-router";
import { IconButton } from "@ui/molecules/icon-button";
import { AppRail, type AppShellNavItem, AppShell as ShellFrame } from "@ui/templates/app-shell";
import { Settings } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { installationId } from "@/app/installation-context";
import { ActionFailureHost, PageTitleContext } from "@/components/cockpit/patterns";
import { ResponsiveWorkspace } from "@/components/cockpit/patterns/responsive-workspace";
import { StatusStrip } from "@/components/cockpit/patterns/status-strip";
import { FeedbackHost } from "@/features/feedback";
import {
  InstallationFollowupPrompt,
  InstallationImportDialog,
  InstallationNotificationControl,
  PwaRuntime,
} from "@/features/pwa";
import { RunOverlays } from "@/features/runs";
import {
  BrandingAppearance,
  BrandingAttribution,
  BrandingSubtitle,
  BrandingWordmark,
  DesktopNotificationOffer,
  useDesktopNotificationSwitch,
  WorkspaceSwitcher,
} from "@/features/settings";
import { clearFailure } from "@/lib/action-failure";
import { useI18n } from "@/lib/i18n-context";
import { AttentionNotice } from "./attention-notice";
import { dockVisible } from "./chat-dock-model";
import { DesktopStatusBanner } from "./desktop-status";
import { absolute } from "./links";
import { LiveEventsProvider } from "./live-events";
import { useNavShortcuts } from "./nav-shortcuts";
import { navShortcutAria, navShortcutLabel } from "./nav-shortcuts-model";
import {
  type NavigationItem,
  navigationItem,
  navigationTarget,
  settingsActive,
  visibleRail,
} from "./navigation";
import { pageOf, useRouteEntrance } from "./route-entrance";
import { useSession } from "./session";
import { ShellAccount } from "./shell-account";
import { ShellActivity } from "./shell-activity";
import { ShellDock } from "./shell-dock";
import { ShellPalette } from "./shell-palette";
import { AppToaster } from "./toaster";
import { reportProblem } from "./ui-provider";
import { useAttention } from "./use-attention";
import { VersionNotice } from "./version-notice";

function useInboxBadge(enabled: boolean): number {
  const session = useSession();
  const { query, badge } = useAttention(enabled ? session.permissions : []);
  if (!enabled || query.isError) return 0;
  return badge?.count ?? 0;
}

function ShellRail({ items, active }: { items: NavigationItem[]; active: string | null }) {
  const { t } = useI18n();
  const router = useRouter();
  const badge = useInboxBadge(items.some((item) => item.id === "intake"));
  const loud = items.filter((item) => item.place === "rail");
  const railItems: AppShellNavItem[] = items.map((item) => {
    const index = loud.indexOf(item);
    return {
      id: item.id,
      label: t(item.labelKey),
      icon: <item.icon />,
      quiet: item.place === "quiet",
      badge: item.id === "intake" ? badge : undefined,
      shortcut: navShortcutLabel(index) ?? undefined,
      keys: navShortcutAria(index) ?? undefined,
      testId: item.testId,
    };
  });
  return (
    <AppRail
      items={railItems}
      active={active}
      top={
        installationId() ? (
          <BrandingWordmark />
        ) : (
          <>
            <WorkspaceSwitcher />
            <BrandingSubtitle />
          </>
        )
      }
      bottom={<BrandingAttribution />}
      onNavigate={(id) => {
        const item = items.find((entry) => entry.id === id);
        if (item) router.history.push(absolute(navigationTarget(item)));
      }}
    />
  );
}

function ShellContext({ item, title }: { item: NavigationItem | undefined; title: string | null }) {
  const { t } = useI18n();
  if (!item || item.id === "chat") return null;
  const label = t(item.labelKey);
  return (
    <span data-testid="shell-context" className="truncate">
      {title && title !== label ? `${label} › ${title}` : label}
    </span>
  );
}

function SettingsButton({ active }: { active: boolean }) {
  const { t } = useI18n();
  const router = useRouter();
  return (
    <IconButton
      label={t("nav.settings")}
      tooltip={t("nav.settings")}
      data-testid="nav-settings"
      aria-current={active ? "page" : undefined}
      className={active ? "bg-role-compute text-role-compute-ink" : undefined}
      onClick={() => router.history.push(absolute("/settings"))}
    >
      <Settings />
    </IconButton>
  );
}

export function AppShell() {
  const session = useSession();
  const appNotifications = useDesktopNotificationSwitch();
  const { t } = useI18n();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const search = useRouterState({ select: (state) => state.location.searchStr });
  const [pageTitle, setPageTitle] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const titles = useMemo(() => ({ report: setPageTitle }), []);
  const rail = visibleRail(session.permissions);
  const loud = rail.filter((item) => item.place === "rail");
  useNavShortcuts(
    loud.map((item) => navigationTarget(item)),
    () => setPaletteOpen(true),
  );
  const active = navigationItem(pathname, search);

  return (
    <LiveEventsProvider>
      <BrandingAppearance />
      <PageTitleContext.Provider value={titles}>
        <div data-testid="cockpit-shell" data-cockpit-ui className="h-full min-h-0">
          <ShellFrame
            rail={<ShellRail items={rail} active={active?.id ?? null} />}
            context={<ShellContext item={active} title={pageTitle} />}
            onSearch={() => setPaletteOpen(true)}
            actions={
              <>
                <ShellActivity />
                <InstallationNotificationControl app={appNotifications} />
              </>
            }
            settings={<SettingsButton active={settingsActive(active)} />}
            account={<ShellAccount />}
            banner={
              <>
                <DesktopStatusBanner />
                <DesktopNotificationOffer />
                {session.ai_access?.test_responses && (
                  <div className="shrink-0 border-b border-border/70 px-4 py-2 sm:px-8">
                    <StatusStrip
                      tone="warn"
                      testId="ai-test-responses"
                      line={t(
                        session.ai_access.test_responses === "enabled"
                          ? "settings.ai.testResponsesEnabled"
                          : "settings.ai.testResponsesBlocked",
                      )}
                    />
                  </div>
                )}
              </>
            }
            dock={
              dockVisible(pathname) && session.permissions.includes("conversation:read") ? (
                <ShellDock pathname={pathname} search={search} pageTitle={pageTitle} />
              ) : undefined
            }
          >
            <ShellContent />
          </ShellFrame>
        </div>
      </PageTitleContext.Provider>
      <ShellPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
      <AppToaster />
      <InstallationImportDialog />
      <InstallationFollowupPrompt tenantName={session.tenant.display_name} />
      <VersionNotice />
      <RoutedFeedbackHost />
      <AttentionNotice />
      <PwaRuntime />
    </LiveEventsProvider>
  );
}

const requestSupport = () => reportProblem("");

function RoutedFeedbackHost() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const search = useRouterState({ select: (state) => state.location.searchStr });
  return <FeedbackHost pathname={pathname} search={search} onRequested={requestSupport} />;
}

function ShellContent() {
  const page = useRouterState({
    select: (state) => pageOf(state.location.pathname),
  });
  const content = useRef<HTMLDivElement>(null);
  useRouteEntrance(content, page);
  return (
    <ResponsiveWorkspace>
      <div
        ref={content}
        className="flex min-h-0 min-w-0 flex-1 flex-col overflow-clip"
        data-testid="page-content"
      >
        <ActionFailureBase page={page} />
        <Outlet />
      </div>
      <RunOverlays />
    </ResponsiveWorkspace>
  );
}

function ActionFailureBase({ page }: { page: string }) {
  const client = useQueryClient();
  useEffect(() => {
    if (page) clearFailure();
  }, [page]);
  useEffect(
    () =>
      client.getMutationCache().subscribe((event) => {
        if (event.type === "updated" && event.action.type === "success") clearFailure();
      }),
    [client],
  );
  return <ActionFailureHost level="base" className="shrink-0 px-4 pt-3 sm:px-8" />;
}
