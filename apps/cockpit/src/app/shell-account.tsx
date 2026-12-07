import { useRouter } from "@tanstack/react-router";
import { type AccountLink, AccountMenu, type NotificationPause } from "@ui/organisms/account-menu";
import { KeyRound } from "lucide-react";
import { useState } from "react";
import { logout } from "@/api/client";
import { feedbackBridge } from "@/features/feedback";
import {
  installOffered,
  openInstall,
  ReleaseNotesDialog,
  releaseOnSignOut,
  runsInstalled,
} from "@/features/pwa";
import { type PauseOption, usePauseControl, visibleSettingAreas } from "@/features/settings";
import { reportFailure } from "@/lib/action-failure";
import { useI18n } from "@/lib/i18n-context";
import { useTheme } from "@/lib/theme";
import { ACCOUNT_MENU_HREF, accountMenu } from "./account-menu-model";
import { cockpitBasePath } from "./installation-context";
import { absolute } from "./links";
import { useLiveStatus } from "./live-events";
import { LIVE_LABEL } from "./live-indicator";
import { useSession } from "./session";
import { reportProblem } from "./ui-provider";

const PAUSE_OPTION: Readonly<Record<NotificationPause, PauseOption>> = {
  hour: "hour",
  morning: "tomorrow",
  open: "resumed",
};

function roleWord(role: string, t: ReturnType<typeof useI18n>["t"]): string {
  if (role === "admin") return t("role.admin");
  if (role === "member") return t("role.member");
  if (role === "enduser") return t("role.enduser");
  return role;
}

function ShellPause({
  children,
}: {
  children: (control: ReturnType<typeof usePauseControl>) => React.ReactNode;
}) {
  return <>{children(usePauseControl())}</>;
}

export function ShellAccount() {
  const session = useSession();
  const router = useRouter();
  const { t, preference, setPreference } = useI18n();
  const { theme, setTheme } = useTheme();
  const { status } = useLiveStatus();
  const [signingOut, setSigningOut] = useState(false);
  const [releaseNotesOpen, setReleaseNotesOpen] = useState(false);
  const identity =
    session.principal.display_name?.trim() ||
    session.principal.email ||
    session.principal.role_name ||
    t("common.member");
  const entries = accountMenu({
    installOffered: installOffered({
      installed: runsInstalled(),
      desktop: feedbackBridge() !== null,
      secure: typeof window !== "undefined" && window.isSecureContext,
    }),
    permissions: session.permissions,
    settingAreas: visibleSettingAreas({
      permissions: session.permissions,
      isOwner: session.principal.is_owner,
      origin: session.tenant.origin,
    }),
  }).flat();
  const go = (href: string) => router.history.push(absolute(href));
  const links: AccountLink[] = entries.includes("apiAccess")
    ? [
        {
          id: "api-access",
          label: t("nav.apiAccess"),
          icon: <KeyRound aria-hidden />,
          testId: "account-link-api-access",
          onSelect: () => go(ACCOUNT_MENU_HREF.apiAccess ?? "/api-access"),
        },
      ]
    : [];

  async function signOut(): Promise<void> {
    setSigningOut(true);
    try {
      const { endSessionUrl } = await logout();
      await releaseOnSignOut();
      window.location.assign(endSessionUrl ?? cockpitBasePath());
    } catch (failure) {
      reportFailure(t("account.signOutFailed"), failure, {
        body: t("account.signOutFailedDescription"),
      });
      setSigningOut(false);
    }
  }

  const menu = (pause: ReturnType<typeof usePauseControl> | null) => (
    <AccountMenu
      name={identity}
      email={session.principal.email ?? undefined}
      role={roleWord(session.principal.role_name || "member", t)}
      online={status === "live"}
      status={t(LIVE_LABEL[status])}
      lang={preference}
      onLangChange={setPreference}
      theme={theme}
      onThemeChange={setTheme}
      pausedLabel={pause?.loaded ? pause.label : null}
      pauseBusy={pause?.busy ?? false}
      onPause={pause?.loaded ? (option) => pause.pause(PAUSE_OPTION[option]) : undefined}
      onResume={pause?.loaded ? pause.resume : undefined}
      onProfile={() => go(ACCOUNT_MENU_HREF.profile ?? "/settings")}
      links={links}
      onHelp={() => go(ACCOUNT_MENU_HREF.docs ?? "/docs")}
      onReleaseNotes={() => setReleaseNotesOpen(true)}
      onReport={() => reportProblem("")}
      onInstall={entries.includes("install") ? () => openInstall() : undefined}
      signingOut={signingOut}
      onSignOut={() => void signOut()}
    />
  );

  return (
    <>
      {entries.includes("pause") ? <ShellPause>{menu}</ShellPause> : menu(null)}
      <ReleaseNotesDialog open={releaseNotesOpen} onOpenChange={setReleaseNotesOpen} />
    </>
  );
}
