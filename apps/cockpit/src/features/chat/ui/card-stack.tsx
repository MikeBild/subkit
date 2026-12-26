import type { Card } from "@catalog/cards/kinds.ts";
import { cardToSurface } from "@catalog/cards/to-surface.ts";
import { A2uiSurface } from "@catalog/react/A2uiSurface.tsx";
import { createSurfaceStore } from "@catalog/react/surface-store.ts";
import { useI18n as useUiI18n } from "@ui/lib/ui-context";
import { useMemo, useState } from "react";
import type { TranslationKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import type { ActRequest, CardId, ClosedNote } from "../model/card-flow";
import type { CardStack, ClosedCardItem, ServerSupportItem } from "../model/card-stack";
import type { SupportToggle } from "../model/support";
import { SupportCard } from "./support-card";

const IGNORE = () => undefined;

const EXPIRY_KEYS: ReadonlyMap<string, TranslationKey> = new Map([
  ["deadline_passed", "card.expiredDeadline"],
  ["prompt_expired", "card.expiredDeadline"],
  ["approval_expired", "card.expiredDeadline"],
  ["credential_setup_expired", "card.expiredDeadline"],
  ["local_confirmation_expired", "card.expiredDeadline"],
  ["handover_expired", "card.expiredDeadline"],
  ["handover_time_limit", "card.expiredDeadline"],
  ["approval_abandoned", "card.expiredUnanswered"],
]);

export function expiredKey(reason: string | null): TranslationKey {
  return (reason ? EXPIRY_KEYS.get(reason) : undefined) ?? "card.expired";
}

export function ClosedNoteLine({ note }: { note: ClosedNote }) {
  const { t } = useI18n();
  const line = (() => {
    switch (note.kind) {
      case "superseded":
        return note.by ? t("card.superseded", { title: note.by }) : t("card.supersededUnknown");
      case "expired":
        return t(expiredKey(note.reason));
      case "cancelled":
        return t("card.cancelled");
      case "fulfilled":
        return note.savedOnly
          ? t("finalRun.savedOnly")
          : note.rule
            ? t("finalRun.confirmedByRule", { name: note.rule })
            : note.typed
              ? t("card.typed", { text: note.typed })
              : t("card.fulfilled");
    }
  })();
  return (
    <p role="status" className="text-xs text-muted-foreground" data-note={note.kind}>
      {line}
    </p>
  );
}

function CatalogSurface({ card }: { card: Card }) {
  const { t } = useUiI18n();
  const store = useMemo(() => createSurfaceStore([cardToSurface(card, t.catalog)]), [card, t]);
  return <A2uiSurface store={store} surfaceId={card.id} onAction={IGNORE} />;
}

export function ClosedCard({ item }: { item: ClosedCardItem }) {
  return (
    <li
      className="flex flex-col gap-1 rounded-xl border border-dashed p-3 opacity-80"
      data-testid="chat-closed-card"
      data-card-id={item.id}
    >
      {item.catalog ? (
        <CatalogSurface card={item.catalog} />
      ) : (
        <p className="text-sm text-muted-foreground line-through decoration-muted-foreground/40">
          {item.headline}
        </p>
      )}
      <ClosedNoteLine note={item.note} />
    </li>
  );
}

function ServerSupport({
  item,
  onAct,
  onHide,
  onReply,
}: {
  item: ServerSupportItem;
  onAct: (cardId: CardId, request: ActRequest) => void;
  onHide: (cardId: CardId) => void;
  onReply: () => void;
}) {
  const [problem, setProblem] = useState(item.problem);
  const [editing, setEditing] = useState(false);
  const phase = item.busy
    ? "sending"
    : item.failed && item.phase === "draft"
      ? "failed"
      : item.phase;
  return (
    <SupportCard
      testId={`support-card-${item.id}`}
      phase={phase}
      problem={problem}
      editing={editing}
      chips={{
        context: item.context,
        lastError: item.lastError,
        diagnostics: true,
        screenshot: null,
      }}
      reply={item.reply}
      refused={item.refused}
      approvalNeeded={item.approvalNeeded}
      onType={setProblem}
      onToggle={(_chip: SupportToggle) => undefined}
      onEditing={setEditing}
      onSend={() =>
        onAct(item.id, {
          action: "send",
          ...(problem.trim() && problem !== item.problem
            ? { output: { problem: problem.trim() } }
            : {}),
        })
      }
      onDismiss={() =>
        item.phase === "draft" ? onAct(item.id, { action: "dismiss" }) : onHide(item.id)
      }
      onReply={onReply}
      onResolve={() => onHide(item.id)}
    />
  );
}

export function ChatCardStack({
  stack,
  onAct,
  onReply,
}: {
  stack: CardStack;
  onAct: (cardId: CardId, request: ActRequest) => void;
  onReply: () => void;
}) {
  const { t } = useI18n();
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const hide = (id: CardId) => setHidden((current) => new Set(current).add(id));
  const support = stack.support.filter((item) => !hidden.has(item.id));
  if (stack.closed.length === 0 && support.length === 0) return null;
  return (
    <div className="flex flex-col gap-3" data-testid="chat-card-stack">
      {stack.closed.length > 0 ? (
        <ul aria-label={t("card.history")} className="flex flex-col gap-2">
          {stack.closed.map((item) => (
            <ClosedCard key={item.id} item={item} />
          ))}
        </ul>
      ) : null}
      {support.map((item) => (
        <ServerSupport key={item.id} item={item} onAct={onAct} onHide={hide} onReply={onReply} />
      ))}
    </div>
  );
}
