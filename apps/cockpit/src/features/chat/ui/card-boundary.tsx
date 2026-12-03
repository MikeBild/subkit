import type { ReactNode } from "react";
import { ErrorBoundary } from "@/components/cockpit/patterns/error-boundary";
import type { TranslationKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";

export type ChatCardKind = "activity" | "decision" | "approval" | "question" | "result";

const CARD_KIND_KEY: Record<ChatCardKind, TranslationKey> = {
  activity: "chat.cardFailed.kind.activity",
  decision: "chat.cardFailed.kind.decision",
  approval: "chat.cardFailed.kind.approval",
  question: "chat.cardFailed.kind.question",
  result: "chat.cardFailed.kind.result",
};

function CardFallback({ kind, testId }: { kind: ChatCardKind; testId: string }) {
  const { t } = useI18n();
  return (
    <p
      role="status"
      className="rounded-lg border border-dashed px-3 py-2 text-sm text-muted-foreground"
      data-testid={`${testId}-failed`}
      data-card-kind={kind}
    >
      {t("chat.cardFailed.body", { kind: t(CARD_KIND_KEY[kind]) })}
    </p>
  );
}

function Deferred({ render }: { render: () => ReactNode }) {
  return render();
}

export function ChatCardBoundary({
  kind,
  resetKey,
  testId,
  render,
}: {
  kind: ChatCardKind;
  resetKey: string;
  testId: string;
  render: () => ReactNode;
}) {
  return (
    <ErrorBoundary resetKey={resetKey} fallback={<CardFallback kind={kind} testId={testId} />}>
      <Deferred render={render} />
    </ErrorBoundary>
  );
}
