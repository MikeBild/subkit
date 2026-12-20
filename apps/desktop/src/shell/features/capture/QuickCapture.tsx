import { AppMark } from "@ui/atoms/app-mark";
import { Button } from "@ui/atoms/button";
import { Label } from "@ui/atoms/label";
import { Textarea } from "@ui/atoms/textarea";
import { IconButton } from "@ui/molecules/icon-button";
import { Inbox, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { canSubmit } from "../../../shared/quick-capture-model.ts";
import { useI18n, useShell } from "../../adapter/use-shell.tsx";
import { captureHints } from "../../lib/text.ts";

const CAPTURE_ALERTS = {
  failed: "quick.failed",
  unsaved: "quick.unsaved",
  signedOut: "quick.signedOut",
} as const;

export function QuickCapture() {
  const { s, a } = useShell();
  const { t, platform } = useI18n();
  const hints = captureHints(t, platform);
  const [text, setText] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (s.ui.quick) {
      setText("");
      requestAnimationFrame(() => ref.current?.focus());
    }
  }, [s.ui.quick]);
  if (!s.ui.quick) return null;
  const close = () => a.setUi({ quick: false });
  const ready = canSubmit(text, s.capture.phase, s.signedIn);
  const alert = s.signedIn ? s.capture.phase : "signedOut";
  const send = () => {
    if (ready) a.quickNote(text);
  };
  return (
    <div className="fixed inset-x-0 top-24 z-50 flex justify-center px-4">
      <section
        role="dialog"
        aria-modal="false"
        aria-label={t("quick.title")}
        className="w-full max-w-[560px] rounded-xl border bg-background shadow-window"
      >
        <header className="flex h-10 items-center gap-2 border-b px-4">
          <AppMark size="xs" />
          <h2 className="font-heading text-sm font-semibold">{t("quick.title")}</h2>
          <span className="ml-2 hidden text-xs text-muted-foreground sm:inline">{hints.hint}</span>
          <IconButton
            className="-mr-2 ml-auto"
            label={t("common.close")}
            data-testid="quick-close"
            onClick={close}
          >
            <X />
          </IconButton>
        </header>
        <div className="p-4">
          <Label htmlFor="quick-note" className="sr-only">
            {t("quick.label")}
          </Label>
          <Textarea
            id="quick-note"
            ref={ref}
            rows={3}
            value={text}
            placeholder={t("quick.ph")}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                close();
              }
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                send();
              }
            }}
            className="min-h-0 resize-none rounded-none border-0 bg-transparent p-0 text-base leading-6 shadow-none outline-none md:text-base"
          />
        </div>
        <footer className="flex items-center justify-between gap-4 border-t px-4 py-2">
          {alert === "failed" || alert === "unsaved" || alert === "signedOut" ? (
            <span role="alert" className="text-xs text-destructive-ink">
              {t(CAPTURE_ALERTS[alert])}
            </span>
          ) : s.capture.phase === "queued" ? (
            <span role="status" className="text-xs text-muted-foreground">
              {t("quick.queued")}
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">
              {s.online ? null : t("common.offline")}
            </span>
          )}
          <Button
            size="sm"
            data-testid="quick-send"
            title={hints.keys}
            disabled={!ready}
            aria-busy={s.capture.phase === "sending"}
            onClick={send}
          >
            <Inbox className="size-4" aria-hidden />
            {t("quick.send")}
          </Button>
        </footer>
      </section>
    </div>
  );
}
