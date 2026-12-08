import { Skeleton } from "@ui/atoms/skeleton";
import { SettingsRowSkeleton } from "@ui/molecules/settings-row";
import type { MouseEvent, ReactNode } from "react";
import { absolute, apiAccessHref, peopleHref, settingsHref } from "@/app/links";
import { StatusBadge } from "@/components/cockpit/patterns";
import type { TranslationKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import { connectedChatPlatforms, type EngineAreaId, ownObjectStore } from "../model/settings-areas";
import {
  ExpertLink,
  GUIDED_ROWS,
  type GuidedContext,
  GuidedRows,
  guidedItem,
  QUESTION_CARD,
  Question,
} from "./settings-guided";

interface AreaQuestion {
  title: TranslationKey;
  help?: TranslationKey;
  line?: TranslationKey;
  paths: readonly string[];
  testId: string;
}

const AREA_QUESTIONS: Readonly<Partial<Record<EngineAreaId, readonly AreaQuestion[]>>> = {
  access: [
    {
      title: "settings.question.access.signIn",
      help: "settings.question.access.signInHelp",
      paths: ["auth.providers", "auth.enable_signup"],
      testId: "sign-in",
    },
    {
      title: "settings.question.access.products",
      help: "settings.question.access.productsHelp",
      paths: ["products"],
      testId: "products",
    },
    {
      title: "settings.question.access.assistants",
      help: "settings.question.access.assistantsHelp",
      paths: ["auth.mcp_oauth.enabled", "mcp.read_only"],
      testId: "assistants",
    },
    {
      title: "settings.question.access.egress",
      help: "settings.question.access.egressHelp",
      paths: ["egress.mode", "spec.allow_private_fetch"],
      testId: "egress",
    },
  ],
  notifications: [
    {
      title: "settings.question.notifications.push",
      paths: ["notifications.push.enabled"],
      testId: "push",
    },
    {
      title: "settings.question.notifications.threshold",
      paths: ["notifications.push.thresholdSec"],
      testId: "threshold",
    },
    {
      title: "settings.question.notifications.retention",
      paths: ["notifications.inbox.retention_days"],
      testId: "retention",
    },
  ],
  operations: [
    {
      title: "settings.question.operations.deployment",
      line: "settings.question.operations.deploymentLine",
      paths: ["deployment.mode"],
      testId: "deployment",
    },
  ],
};

const AREA_EXPERT_SECTION: Readonly<Record<EngineAreaId, string>> = {
  ai: "llm",
  access: "auth",
  channels: "platform",
  notifications: "notifications",
  operations: "deployment",
  privacy: "storage",
};

function areaExpertHref(area: EngineAreaId): string {
  return settingsHref(null, { section: AREA_EXPERT_SECTION[area] });
}

function ChatPlatforms({ ctx }: { ctx: GuidedContext }) {
  const { t } = useI18n();
  const platforms = connectedChatPlatforms(ctx.items).filter((platform) =>
    guidedItem(ctx, platform.secret),
  );
  if (platforms.length === 0) return null;
  return (
    <Question title={t("settings.question.connections.chat")} testId="settings-question-chat">
      <ul className="grid gap-2 sm:grid-cols-3">
        {platforms.map((platform) => (
          <li
            key={platform.id}
            className="grid gap-1 rounded-xl border p-3"
            data-testid={`settings-chat-${platform.id}`}
          >
            <span className="text-sm font-medium">{platform.name}</span>
            <span className="text-xs text-muted-foreground">
              {t("settings.question.connections.chatLine", { platform: platform.name })}
            </span>
            <span className="flex flex-wrap items-center gap-2">
              <StatusBadge
                state={platform.connected ? "ok" : "neutral"}
                label={t(
                  platform.connected
                    ? "settings.question.connections.connected"
                    : "settings.question.connections.notSetUp",
                )}
              />
              {platform.connected ? null : (
                <ExpertLink
                  href={settingsHref(null, { section: "platform" })}
                  label={t("settings.question.connections.setUp")}
                  onNavigate={ctx.navigate}
                  className="text-xs"
                  testId={`settings-chat-${platform.id}-setup`}
                />
              )}
            </span>
          </li>
        ))}
      </ul>
    </Question>
  );
}

function StorageQuestion({ ctx }: { ctx: GuidedContext }) {
  const { t } = useI18n();
  if (!guidedItem(ctx, "storage.object_store.bucket")) return null;
  const own = ownObjectStore(ctx.items);
  return (
    <Question
      title={t("settings.question.connections.storage")}
      help={t("settings.question.connections.storageHelp")}
      testId="settings-question-storage"
    >
      <p className="text-sm" data-testid="settings-storage-state">
        {t(
          own
            ? "settings.question.connections.storageOwn"
            : "settings.question.connections.storageSubkit",
        )}
      </p>
      <ExpertLink
        href={settingsHref(null, { section: "storage" })}
        label={t("settings.all.title")}
        onNavigate={ctx.navigate}
        className="text-xs"
        testId="settings-storage-expert"
      />
    </Question>
  );
}

function inPlace(ctx: GuidedContext, href: string) {
  return (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    event.preventDefault();
    ctx.navigate(href);
  };
}

const AREA_LIST = "grid gap-5";

export function AreaListSkeleton({ area }: { area?: string | undefined }) {
  const questions = (area ? AREA_QUESTIONS[area as EngineAreaId] : undefined) ?? [];
  const shown = questions.length > 0 ? questions.map((question) => question.paths.length) : [2, 1];
  return (
    <div aria-hidden className={AREA_LIST} data-slot="settings-area-skeleton">
      {shown.map((rows, index) => (
        <div key={index} className={QUESTION_CARD}>
          <div className="grid gap-1">
            <Skeleton className={index % 2 ? "h-6 w-40" : "h-6 w-56"} />
          </div>
          <div className={GUIDED_ROWS}>
            {Array.from({ length: rows }, (_, row) => (
              <SettingsRowSkeleton
                key={row}
                control="select"
                className="border-t px-4 py-2.5 first:border-t-0"
                controlClassName="w-full @min-[560px]/settings-panel:w-80"
              />
            ))}
          </div>
        </div>
      ))}
      <div className="border-t pt-4">
        <Skeleton className="h-5 w-40" />
      </div>
    </div>
  );
}

export function AreaList({
  area,
  ctx,
  before,
  after,
}: {
  area: EngineAreaId;
  ctx: GuidedContext;
  before?: ReactNode;
  after?: ReactNode;
}) {
  const { t } = useI18n();
  const questions = (AREA_QUESTIONS[area] ?? []).filter((question) =>
    question.paths.some((path) => guidedItem(ctx, path)),
  );
  return (
    <div className={AREA_LIST} data-testid={`settings-area-${area}`}>
      {before}
      {questions.map((question) => (
        <Question
          key={question.testId}
          title={t(question.title)}
          help={question.help ? t(question.help) : undefined}
          note={question.line ? t(question.line) : undefined}
          testId={`settings-question-${question.testId}`}
        >
          <GuidedRows ctx={ctx} paths={question.paths} />
        </Question>
      ))}
      {area === "channels" ? (
        <>
          <ChatPlatforms ctx={ctx} />
          <a
            data-testid="settings-telegram-channel"
            className="text-sm font-medium underline-offset-2 hover:underline"
            href={absolute("/settings/telegram")}
            onClick={inPlace(ctx, "/settings/telegram")}
          >
            Telegram →
          </a>
        </>
      ) : null}
      {area === "privacy" ? <StorageQuestion ctx={ctx} /> : null}
      {area === "access" ? (
        <div className="grid gap-1 text-sm">
          <a
            href={absolute(peopleHref())}
            className="font-medium underline-offset-2 hover:underline"
            data-testid="settings-access-people"
            onClick={inPlace(ctx, peopleHref())}
          >
            {t("settings.question.access.people")} →
          </a>
          <a
            href={absolute(apiAccessHref())}
            className="font-medium underline-offset-2 hover:underline"
            data-testid="settings-access-api"
            onClick={inPlace(ctx, apiAccessHref())}
          >
            {t("settings.question.access.api")} →
          </a>
        </div>
      ) : null}
      {after}
      {area === "operations" ? null : (
        <div className="border-t pt-4">
          <ExpertLink
            href={areaExpertHref(area)}
            label={t("settings.all.title")}
            onNavigate={ctx.navigate}
            testId={`settings-area-${area}-expert`}
          />
        </div>
      )}
    </div>
  );
}
