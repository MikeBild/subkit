import { type RefObject, useCallback, useEffect, useRef } from "react";
import { type Disclosure, useDisclosure } from "./use-disclosure";

export interface Popover<T extends HTMLElement, C extends HTMLElement> extends Disclosure {
  triggerRef: RefObject<T | null>;
  contentRef: RefObject<C | null>;
  close(options?: { focusTrigger?: boolean }): void;
  triggerProps: {
    "aria-expanded": boolean;
    "aria-haspopup": "menu" | "dialog";
    onClick(): void;
  };
}

export function usePopover<
  T extends HTMLElement = HTMLButtonElement,
  C extends HTMLElement = HTMLDivElement,
>({
  initial = false,
  kind = "dialog",
}: {
  initial?: boolean;
  kind?: "menu" | "dialog";
} = {}): Popover<T, C> {
  const disclosure = useDisclosure(initial);
  const triggerRef = useRef<T | null>(null);
  const contentRef = useRef<C | null>(null);
  const { open, setOpen } = disclosure;
  const close = useCallback(
    ({ focusTrigger = true }: { focusTrigger?: boolean } = {}) => {
      setOpen(false);
      if (focusTrigger) triggerRef.current?.focus();
    },
    [setOpen],
  );
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      close();
    };
    const onPointer = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (contentRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      close({ focusTrigger: false });
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open, close]);
  return {
    ...disclosure,
    onClose: () => close(),
    triggerRef,
    contentRef,
    close,
    triggerProps: { "aria-expanded": open, "aria-haspopup": kind, onClick: disclosure.onToggle },
  };
}
