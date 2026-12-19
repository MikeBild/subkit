import type { TakeoverInput } from "@shared/device/takeover.ts";
import { Button } from "@ui/atoms/button";
import { Spinner } from "@ui/atoms/spinner";
import { IconButton } from "@ui/molecules/icon-button";
import { Dialog, DialogContent, DialogTitle } from "@ui/organisms/dialog";
import { ArrowLeft, Lock, LockOpen, Maximize2, RotateCw } from "lucide-react";
import { type PointerEvent, useEffect, useId, useRef, useState } from "react";
import { dialogWidthClass } from "@/components/cockpit/patterns";
import type { TranslationKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import { hostOf } from "../model/live-view";
import {
  keyInput,
  MOVE_INTERVAL_MS,
  nextPress,
  type PressedAt,
  pointerInput,
  pointIn,
  TAP_SLOP_PX,
  textInputs,
  wheelInput,
} from "../model/takeover-input";
import type { TakeoverPhase } from "../model/web-takeover";

export interface TakeoverImage {
  src: string;
  width: number;
  height: number;
  url: string | null;
}

export interface TakeoverProps {
  image: TakeoverImage | null;
  onInput: (input: TakeoverInput) => void;
  onHandBack: () => void;
  onReconnect: () => void;
  phase: TakeoverPhase;
}

function Surface({ image, onInput }: { image: TakeoverImage; onInput: TakeoverProps["onInput"] }) {
  const { t } = useI18n();
  const hint = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const touch = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);
  const pressed = useRef<PressedAt | null>(null);
  const movedAt = useRef(0);
  const send = useRef(onInput);
  send.current = onInput;

  useEffect(() => {
    const area = field.current;
    if (!area) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const scale = event.deltaMode === 1 ? 16 : 1;
      const point = pointIn(area.getBoundingClientRect(), event.clientX, event.clientY);
      send.current(wheelInput(point, event.deltaX * scale, event.deltaY * scale));
    };
    area.addEventListener("wheel", onWheel, { passive: false });
    return () => area.removeEventListener("wheel", onWheel);
  }, []);

  const pointOf = (event: PointerEvent<HTMLTextAreaElement>) =>
    pointIn(event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY);

  const flush = (area: HTMLTextAreaElement) => {
    for (const input of textInputs(area.value)) onInput(input);
    area.value = "";
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div
        className="relative overflow-hidden rounded-lg border bg-muted focus-within:ring-2 focus-within:ring-ring"
        style={{ aspectRatio: `${image.width} / ${image.height}` }}
      >
        <img src={image.src} alt="" className="size-full" draggable={false} />
        <textarea
          ref={field}
          aria-label={t("chat.takeover.page")}
          aria-describedby={hint}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          data-testid="chat-takeover-page"
          className="absolute inset-0 size-full cursor-default touch-none resize-none opacity-0"
          onPointerDown={(event) => {
            const point = pointOf(event);
            event.currentTarget.setPointerCapture(event.pointerId);
            if (event.pointerType === "touch") {
              touch.current = {
                id: event.pointerId,
                x: event.clientX,
                y: event.clientY,
                moved: false,
              };
              return;
            }
            pressed.current = nextPress(pressed.current, {
              button: event.button,
              x: event.clientX,
              y: event.clientY,
              at: event.timeStamp,
            });
            onInput(pointerInput("down", point, event.button, pressed.current.clicks));
          }}
          onPointerMove={(event) => {
            const start = touch.current;
            if (event.pointerType === "touch") {
              if (!start || start.id !== event.pointerId) return;
              const dx = start.x - event.clientX;
              const dy = start.y - event.clientY;
              if (!start.moved && Math.hypot(dx, dy) < TAP_SLOP_PX) return;
              if (performance.now() - movedAt.current < MOVE_INTERVAL_MS) return;
              movedAt.current = performance.now();
              const scale = image.width / Math.max(1, event.currentTarget.clientWidth);
              touch.current = { ...start, x: event.clientX, y: event.clientY, moved: true };
              onInput(wheelInput(pointOf(event), dx * scale, dy * scale));
              return;
            }
            if (performance.now() - movedAt.current < MOVE_INTERVAL_MS) return;
            movedAt.current = performance.now();
            onInput(pointerInput("move", pointOf(event)));
          }}
          onPointerUp={(event) => {
            const point = pointOf(event);
            if (event.pointerType === "touch") {
              const tapped = touch.current?.id === event.pointerId && !touch.current.moved;
              touch.current = null;
              if (tapped) {
                onInput(pointerInput("down", point));
                onInput(pointerInput("up", point));
              }
              return;
            }
            onInput(pointerInput("up", point, event.button, pressed.current?.clicks));
          }}
          onPointerCancel={() => {
            touch.current = null;
          }}
          onContextMenu={(event) => event.preventDefault()}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Escape") {
              event.currentTarget.blur();
              return;
            }
            const input = keyInput(event);
            if (!input) return;
            event.preventDefault();
            onInput(input);
          }}
          onInput={(event) => {
            if (!(event.nativeEvent as InputEvent).isComposing) flush(event.currentTarget);
          }}
          onCompositionEnd={(event) => flush(event.currentTarget)}
        />
      </div>
      <p id={hint} className="text-xs text-muted-foreground">
        {t("chat.takeover.hint")}
      </p>
    </div>
  );
}

const PROBLEM: Partial<Record<TakeoverPhase, TranslationKey>> = {
  lost: "chat.takeover.lost",
  ended: "chat.takeover.ended",
  replaced: "chat.takeover.replaced",
  elsewhere: "chat.takeover.elsewhere",
  insecure: "chat.takeover.needsHttps",
};

export function TakeoverView({ image, onInput, onHandBack, onReconnect, phase }: TakeoverProps) {
  const { t } = useI18n();
  const [large, setLarge] = useState(false);
  const host = hostOf(image?.url ?? null);
  const secure = image?.url?.startsWith("https://") === true;
  const Safety = secure ? Lock : LockOpen;
  const problem = PROBLEM[phase];
  const surface = problem ? (
    <div
      role="status"
      className="flex aspect-video flex-col items-center justify-center gap-3 rounded-lg border bg-muted/40 px-4 text-center text-xs text-muted-foreground"
      data-testid="chat-takeover-problem"
    >
      {t(problem)}
      {phase === "lost" || phase === "replaced" || phase === "elsewhere" ? (
        <Button size="sm" variant="outline" onClick={onReconnect} data-testid="chat-takeover-retry">
          {t(phase === "replaced" ? "chat.takeover.here" : "chat.takeover.reconnect")}
        </Button>
      ) : null}
    </div>
  ) : image ? (
    <Surface image={image} onInput={onInput} />
  ) : (
    <p
      role="status"
      className="flex aspect-video items-center justify-center gap-2 rounded-lg border bg-muted/40 text-xs text-muted-foreground"
      data-testid="chat-takeover-loading"
    >
      <Spinner className="size-4" aria-hidden />
      {t("chat.takeover.loading")}
    </p>
  );
  const bar = (
    <div className="flex items-center gap-1">
      <IconButton
        data-testid="chat-takeover-back"
        label={t("chat.takeover.back")}
        disabled={!image}
        onClick={() => onInput({ type: "back" })}
      >
        <ArrowLeft />
      </IconButton>
      <IconButton
        data-testid="chat-takeover-reload"
        label={t("chat.takeover.reload")}
        disabled={!image}
        onClick={() => onInput({ type: "reload" })}
      >
        <RotateCw />
      </IconButton>
      <span
        className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md border px-2 py-1 text-xs"
        data-testid="chat-takeover-address"
      >
        {host ? (
          <Safety
            className="size-3 shrink-0"
            role="img"
            aria-label={t(secure ? "chat.takeover.secure" : "chat.takeover.insecure")}
          />
        ) : null}
        <span className="truncate" title={image?.url ?? undefined}>
          {host ?? t("chat.takeover.noAddress")}
        </span>
      </span>
      {large ? null : (
        <IconButton
          data-testid="chat-takeover-enlarge"
          label={t("chat.takeover.enlarge")}
          disabled={!image}
          onClick={() => setLarge(true)}
        >
          <Maximize2 />
        </IconButton>
      )}
    </div>
  );
  const handBack = (
    <Button onClick={onHandBack} data-testid="chat-live-hand-back">
      {t("chat.live.handBack")}
    </Button>
  );
  return (
    <div className="flex flex-col gap-2" data-testid="chat-takeover">
      {large ? null : bar}
      {large ? null : surface}
      {large ? null : handBack}
      <p className="text-xs text-muted-foreground">{t("chat.takeover.private")}</p>
      <Dialog open={large} onOpenChange={setLarge}>
        <DialogContent
          className={dialogWidthClass("screen")}
          onEscapeKeyDown={(event) => {
            if (document.activeElement?.tagName === "TEXTAREA") event.preventDefault();
          }}
        >
          <DialogTitle>{t("chat.live.status.handover")}</DialogTitle>
          {bar}
          {surface}
          {handBack}
        </DialogContent>
      </Dialog>
    </div>
  );
}
