import { Avatar, AvatarFallback } from "@ui/atoms/avatar";
import { StatusDot } from "@ui/atoms/status-dot";
import { type UiLang, useI18n } from "@ui/lib/ui-context";
import { cn } from "@ui/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@ui/molecules/popover";
import { SegmentedControl } from "@ui/molecules/segmented-control";
import { Loader2 } from "lucide-react";
import { type ReactNode, useState } from "react";

export type AccountTheme = "light" | "dark" | "system";
export type AccountLanguage = "auto" | UiLang;
export type NotificationPause = "hour" | "morning" | "open";

export interface AccountLink {
  id: string;
  label: string;
  icon?: ReactNode;
  testId?: string | undefined;
  onSelect(): void;
}

const LANGUAGES = ["auto", "de", "en"] as const satisfies readonly AccountLanguage[];
const THEMES = ["system", "light", "dark"] as const satisfies readonly AccountTheme[];
const PAUSES = ["hour", "morning", "open"] as const satisfies readonly NotificationPause[];

export const PAUSE_TEST_IDS = {
  hour: "account-pause-hour",
  morning: "account-pause-tomorrow",
  open: "account-pause-resumed",
} as const satisfies Record<NotificationPause, string>;

export const initialsOf = (name: string) =>
  name
    .split(/[@\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toLocaleUpperCase())
    .join("") || "SK";

const ROW =
  "flex w-full items-center gap-2.5 rounded-control px-2.5 py-2 text-left text-sm hover:bg-secondary focus-visible:bg-secondary disabled:opacity-60 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground";

function Divider() {
  return <span aria-hidden className="mx-1.5 my-1 block h-px bg-border" />;
}

function Group({
  label,
  testId,
  children,
}: {
  label: string;
  testId: string;
  children: ReactNode;
}) {
  return (
    <div data-testid={testId} className="flex flex-col gap-1.5 px-2.5 py-1.5">
      <span className="text-xs font-semibold text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

export function AccountMenu({
  name,
  email,
  role,
  online,
  status,
  lang,
  onLangChange,
  theme,
  onThemeChange,
  pausedLabel,
  pauseBusy = false,
  onPause,
  onResume,
  onProfile,
  links = [],
  onHelp,
  onReleaseNotes,
  onReport,
  onInstall,
  signingOut = false,
  onSignOut,
}: {
  name: string;
  email?: string | undefined;
  role?: string | undefined;
  online: boolean;
  status?: string | undefined;
  lang: AccountLanguage;
  onLangChange(lang: AccountLanguage): void;
  theme: AccountTheme;
  onThemeChange(theme: AccountTheme): void;
  pausedLabel?: string | null | undefined;
  pauseBusy?: boolean;
  onPause?: ((pause: NotificationPause) => void) | undefined;
  onResume?: (() => void) | undefined;
  onProfile(): void;
  links?: readonly AccountLink[];
  onHelp(): void;
  onReleaseNotes(): void;
  onReport(): void;
  onInstall?: (() => void) | undefined;
  signingOut?: boolean;
  onSignOut(): void;
}) {
  const { t } = useI18n();
  const a = t.account;
  const [open, setOpen] = useState(false);
  const close = (action: () => void) => () => {
    setOpen(false);
    action();
  };
  const initials = initialsOf(name);
  const action = (link: AccountLink) => (
    <button
      key={link.id}
      type="button"
      data-testid={link.testId}
      onClick={close(link.onSelect)}
      className={ROW}
    >
      {link.icon}
      {link.label}
    </button>
  );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        title={a.title}
        data-testid="account-menu-trigger"
        className="relative inline-flex size-10 shrink-0 items-center justify-center rounded-full hover:bg-secondary"
      >
        <span className="sr-only">{a.label(name)}</span>
        <Avatar aria-hidden className="size-8.5">
          <AvatarFallback className="text-xs font-semibold">{initials}</AvatarFallback>
        </Avatar>
        <StatusDot
          tone={online ? "success" : "neutral"}
          className="absolute right-0.5 bottom-0.5 ring-2 ring-background"
        />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={8}
        collisionPadding={8}
        aria-label={a.menu}
        data-testid="account-menu"
        className="flex max-h-[min(40rem,85dvh)] w-80 flex-col overflow-y-auto p-1.5"
      >
        <button
          type="button"
          data-testid="account-link-profile"
          onClick={close(onProfile)}
          className={cn(ROW, "gap-3")}
        >
          <Avatar className="size-9">
            <AvatarFallback className="text-sm font-semibold">{initials}</AvatarFallback>
          </Avatar>
          <span className="flex min-w-0 flex-col">
            <span data-testid="account-name" className="truncate font-semibold">
              {name}
            </span>
            {email && email !== name ? (
              <span className="truncate text-xs text-muted-foreground">{email}</span>
            ) : null}
            {role ? (
              <span data-testid="account-role" className="text-xs text-muted-foreground">
                {role}
              </span>
            ) : null}
          </span>
        </button>
        <span
          role="status"
          data-testid="account-connection"
          className={cn(
            "flex items-center gap-1.5 px-2.5 pt-0.5 pb-2 text-xs",
            online ? "text-success-ink" : "text-muted-foreground",
          )}
        >
          <StatusDot tone={online ? "success" : "neutral"} />
          {status ?? (online ? a.online : a.offline)}
        </span>
        <Divider />
        <Group label={a.language} testId="account-language-menu">
          <SegmentedControl
            label={a.language}
            value={lang}
            onValueChange={(next) => {
              const found = LANGUAGES.find((option) => option === next);
              if (found) onLangChange(found);
            }}
            options={LANGUAGES.map((option) => ({
              value: option,
              label: a.languages[option],
              testId: `account-language-${option}`,
            }))}
          />
        </Group>
        <Group label={a.theme} testId="account-theme-menu">
          <SegmentedControl
            label={a.theme}
            value={theme}
            onValueChange={(next) => {
              const found = THEMES.find((option) => option === next);
              if (found) onThemeChange(found);
            }}
            options={THEMES.map((option) => ({
              value: option,
              label: a.themes[option],
              testId: `account-theme-${option}`,
            }))}
          />
        </Group>
        {onPause || onResume ? <Divider /> : null}
        {pausedLabel && onResume ? (
          <button
            type="button"
            disabled={pauseBusy}
            data-testid="account-pause-resume"
            onClick={close(onResume)}
            className={ROW}
          >
            <span className="flex flex-col">
              <span>{a.resume}</span>
              <span data-testid="account-pause-state" className="text-xs text-warning-ink">
                {pausedLabel}
              </span>
            </span>
          </button>
        ) : onPause ? (
          <Group label={a.pause} testId="account-pause-menu">
            <span className="flex flex-wrap gap-1.5">
              {PAUSES.map((pause) => (
                <button
                  key={pause}
                  type="button"
                  disabled={pauseBusy}
                  data-testid={PAUSE_TEST_IDS[pause]}
                  onClick={close(() => onPause(pause))}
                  className="rounded-full border px-2.5 py-1 text-xs font-medium hover:bg-secondary disabled:opacity-60"
                >
                  {a.pauses[pause]}
                </button>
              ))}
            </span>
          </Group>
        ) : null}
        <Divider />
        {links.map(action)}
        {action({ id: "help", label: a.help, testId: "account-link-docs", onSelect: onHelp })}
        {action({
          id: "release-notes",
          label: a.releaseNotes,
          testId: "account-release-notes",
          onSelect: onReleaseNotes,
        })}
        {action({
          id: "report",
          label: t.report.label,
          testId: "account-report-problem",
          onSelect: onReport,
        })}
        {onInstall
          ? action({
              id: "install",
              label: a.install,
              testId: "account-install",
              onSelect: onInstall,
            })
          : null}
        <Divider />
        <button
          type="button"
          disabled={signingOut}
          data-testid="account-sign-out"
          onClick={onSignOut}
          className={ROW}
        >
          {signingOut ? <Loader2 aria-hidden className="animate-spin" /> : null}
          {signingOut ? a.signingOut : a.signOut}
        </button>
      </PopoverContent>
    </Popover>
  );
}
