import { useLayoutEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n-context";

export function LeadText({ text, testId }: { text: string; testId?: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [clipped, setClipped] = useState(false);
  const body = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const node = body.current;
    if (!node || open) return;
    const measure = () => setClipped(node.scrollHeight > node.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [open]);
  return (
    <span className="flex flex-col items-start gap-0.5" data-testid={testId}>
      <span ref={body} className={open ? "break-words" : "line-clamp-2 break-words"}>
        {text}
      </span>
      {clipped || open ? (
        <button
          type="button"
          aria-expanded={open}
          data-testid={testId ? `${testId}-toggle` : undefined}
          className="text-xs font-medium text-foreground underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
          onClick={() => setOpen(!open)}
        >
          {t(open ? "pattern.less" : "pattern.more")}
        </button>
      ) : null}
    </span>
  );
}
