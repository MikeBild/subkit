import { deviceAction } from "@shared/device/actions.ts";
import type { DeviceCommandKind } from "@shared/device/protocol.ts";
import { Button } from "@ui/atoms/button";
import { Pill } from "@ui/atoms/pill";
import { STATUS_PILL_TONE, STATUS_TONE, type StatusState } from "@ui/lib/status-vocabulary";
import { Dialog, DialogContent, DialogTitle } from "@ui/organisms/dialog";
import { EyeOff, Globe, Maximize2, MonitorSmartphone, ShieldAlert, Square } from "lucide-react";
import { useState } from "react";
import { dialogWidthClass, SectionSubheading } from "@/components/cockpit/patterns";
import type { TranslationKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import type { LiveViewState } from "../hooks/live-view";
import {
  groupSteps,
  hostOf,
  type LiveSession,
  type LiveStatus,
  type LiveStepStatus,
} from "../model/live-view";
import { TakeoverView } from "./takeover-view";

const SESSION: Record<LiveStatus, StatusState> = {
  running: "running",
  asking: "you",
  typing: "you",
  handover: "you",
  stopped: "stopped",
  lost: "service",
  finished: "done",
};

const STEP_NOTE: Partial<Record<LiveStepStatus, { state: StatusState; key: TranslationKey }>> = {
  running: { state: "running", key: "chat.live.step.running" },
  waiting: { state: "you", key: "chat.live.step.waiting" },
  refused: { state: "stopped", key: "chat.live.step.refused" },
  failed: { state: "failed", key: "chat.live.step.failed" },
  stopped: { state: "stopped", key: "chat.live.step.stopped" },
  notRun: { state: "stopped", key: "chat.live.step.notRun" },
};

function stepLabel(kind: DeviceCommandKind): TranslationKey {
  if (kind === "browser.handover" || kind === "computer.handover") return "chat.live.did.handover";
  if (kind === "browser.pay") return "chat.live.did.pay";
  if (kind.startsWith("computer.")) return `chat.live.did.app.${appAction(kind)}`;
  return `chat.live.did.${browserAction(kind)}`;
}

function appAction(kind: DeviceCommandKind): "open" | "read" | "press" | "fill" {
  const action = deviceAction(kind);
  if (action === "open" || action === "fill") return action;
  return action === "press" || action === "focus" ? "press" : "read";
}

function browserAction(
  kind: DeviceCommandKind,
): "open" | "read" | "press" | "fill" | "wait" | "download" | "screenshot" | "signin" {
  const action = deviceAction(kind);
  return action === "focus" || action === "files" ? "read" : action;
}

function missingLine(live: LiveSession, local: boolean): TranslationKey {
  if (!local) return "chat.live.image.elsewhere";
  if (live.imageMissing === "secure_focus") return "chat.live.image.secureFocus";
  if (live.imageMissing === "unavailable") return "chat.live.image.unavailable";
  return "chat.live.image.pending";
}

function LiveImage({ view, live }: { view: LiveViewState; live: LiveSession }) {
  const { t, locale } = useI18n();
  const [large, setLarge] = useState(false);
  const shown = live.imageMissing === null ? view.imageUrl : null;
  if (shown === null || live.image === null)
    return (
      <p
        className="flex aspect-video items-center justify-center rounded-lg border bg-muted/40 px-4 text-center text-xs text-muted-foreground"
        data-testid="chat-live-no-image"
      >
        {t(missingLine(live, view.local))}
      </p>
    );
  const time = new Intl.DateTimeFormat(locale, { timeStyle: "medium" }).format(live.image.at);
  const alt = t("chat.live.image.alt", { page: live.page?.title ?? live.app ?? "" });
  return (
    <figure className="flex flex-col gap-1.5">
      <button
        type="button"
        aria-label={t("chat.live.enlarge")}
        onClick={() => setLarge(true)}
        data-testid="chat-live-image"
        className="group relative overflow-hidden rounded-lg border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <img src={shown} alt={alt} className="aspect-video w-full bg-muted object-contain" />
        <span className="absolute top-2 right-2 rounded-md border bg-background p-1">
          <Maximize2 className="size-3.5" aria-hidden />
        </span>
      </button>
      <figcaption className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="tabular-nums">{t("chat.live.image.at", { time })}</span>
        <span className="inline-flex items-center gap-1">
          <EyeOff className="size-3" aria-hidden />
          {t("chat.live.image.redacted")}
        </span>
      </figcaption>
      <Dialog open={large} onOpenChange={setLarge}>
        <DialogContent className={dialogWidthClass("screen")}>
          <DialogTitle>{live.page?.title ?? live.app ?? t("chat.live.title.browser")}</DialogTitle>
          <img src={shown} alt={alt} className="max-h-[80vh] w-full object-contain" />
        </DialogContent>
      </Dialog>
    </figure>
  );
}

function LiveSteps({ live }: { live: LiveSession }) {
  const { t } = useI18n();
  const groups = groupSteps(live.steps);
  if (groups.length === 0) return null;
  return (
    <ol
      aria-label={t("chat.live.steps")}
      className="flex max-h-60 flex-col gap-1.5 overflow-y-auto text-xs"
      data-testid="chat-live-steps"
    >
      {groups.map((step) => {
        const note = STEP_NOTE[step.status];
        return (
          <li key={step.id} className="flex min-w-0 items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-muted-foreground">
              {t(stepLabel(step.kind))}
              {step.kind === "browser.open" && step.host ? `: ${step.host}` : null}
              {step.count > 1 ? ` (${t("chat.live.times", { count: step.count })})` : null}
            </span>
            {note ? (
              <Pill tone={STATUS_PILL_TONE[STATUS_TONE[note.state]]} className="shrink-0">
                {t(note.key)}
              </Pill>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

export function ChatLivePanel({ view }: { view: LiveViewState }) {
  const { t } = useI18n();
  const { live } = view;
  if (!live) return null;
  const browser = live.capability === "browser";
  const title = live.page?.title ?? live.app;
  const host = hostOf(live.page?.url ?? null);
  const Icon = browser ? Globe : MonitorSmartphone;
  return (
    <section
      aria-label={t(browser ? "chat.live.title.browser" : "chat.live.title.app")}
      className="flex flex-col gap-3 border-b pb-5"
      data-testid="chat-live"
    >
      <header className="flex items-start gap-2">
        <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0 flex-1">
          <SectionSubheading className="truncate text-sm font-semibold" title={title ?? undefined}>
            {title ?? t(browser ? "chat.live.title.browser" : "chat.live.title.app")}
          </SectionSubheading>
          {host ? <p className="truncate text-xs text-muted-foreground">{host}</p> : null}
        </div>
        {live.stoppable ? (
          <Button size="sm" variant="outline" onClick={view.stop} data-testid="chat-live-stop">
            <Square className="size-3.5" aria-hidden />
            {t("chat.live.stop")}
          </Button>
        ) : null}
      </header>
      <div role="status" data-testid="chat-live-status">
        <Pill tone={STATUS_PILL_TONE[STATUS_TONE[SESSION[live.status]]]}>
          {t(`chat.live.status.${live.status}`)}
        </Pill>
        {live.status === "asking" ? (
          <p className="mt-1.5 text-xs text-muted-foreground">
            {live.appAsk ? t("chat.live.appAsk", { app: live.appAsk }) : t("chat.live.askingHint")}
          </p>
        ) : null}
      </div>
      {view.takeover && view.handBack ? (
        <TakeoverView {...view.takeover} onHandBack={view.handBack} />
      ) : (
        <LiveImage view={view} live={live} />
      )}
      {live.status === "handover" && view.handBack && !view.takeover ? (
        <Button onClick={view.handBack} data-testid="chat-live-hand-back">
          {t("chat.live.handBack")}
        </Button>
      ) : null}
      {live.injection ? (
        <p className="flex items-start gap-2 text-xs text-warning-ink">
          <ShieldAlert className="size-4 shrink-0" aria-hidden />
          {t("chat.live.injection")}
        </p>
      ) : null}
      <LiveSteps live={live} />
    </section>
  );
}
