import { useQuery } from "@tanstack/react-query";
import { Skeleton } from "@ui/atoms/skeleton";
import { Clock } from "lucide-react";
import { type ReactNode, useState } from "react";
import { apiCall } from "@/api/call";
import { respondToChatApproval } from "@/api/client";
import { absolute, conversationHref } from "@/app/links";
import { DataState, DetailPage, READING_MEASURE } from "@/components/cockpit/patterns";
import { FinalRunCard, type FinalRunChoice } from "@/features/workflows";
import { formatDateTime } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";

type LinkStatus =
  | "open"
  | "unknown"
  | "expired"
  | "used"
  | "forbidden"
  | "changed"
  | "session_required";

export const FINAL_RUN_LINK_LINES = {
  unknown: "finalRunLink.unknown",
  expired: "finalRunLink.expired",
  used: "finalRunLink.used",
  forbidden: "finalRunLink.forbidden",
  changed: "finalRunLink.changed",
  session_required: "finalRunLink.sessionRequired",
} as const satisfies Record<Exclude<LinkStatus, "open">, string>;

export function finalRunGrant(search: string): string {
  return new URLSearchParams(search).get("grant")?.trim() ?? "";
}

/** The title promises only what the main click does: a run only when the card can start one. */
export function finalRunLinkTitleKey(main: FinalRunChoice | null) {
  return main === "run" ? "finalRunLink.title" : "finalRunLink.titleTurnOn";
}

export function FinalRunLinkPage() {
  const { t, locale } = useI18n();
  const grant = finalRunGrant(window.location.search);
  const [declined, setDeclined] = useState(false);
  const link = useQuery({
    queryKey: ["final-run-link", grant],
    queryFn: () => apiCall("post", "/v1/final-run-links/resolve", { body: { grant } }),
    enabled: grant.length > 0,
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
  });
  const back = { to: "/chat", label: t("finalRunLink.openChat") };
  const page = (body: ReactNode) => (
    <DetailPage
      testId="final-run-link"
      back={back}
      title={t("finalRunLink.page")}
      purpose={t("finalRunLink.intro")}
    >
      <div className={READING_MEASURE}>{body}</div>
    </DetailPage>
  );
  if (!grant)
    return page(
      <DataState state="empty" line={t("finalRunLink.missing")} testId="final-run-link-state" />,
    );
  if (link.isPending)
    return page(
      <DataState
        state="loading"
        line={t("finalRunLink.loading")}
        skeleton={<Skeleton className="h-56 w-full rounded-lg" />}
        testId="final-run-link-state"
      />,
    );
  if (link.isError || !link.data)
    return page(
      <DataState
        state="error"
        line={t("finalRunLink.failed")}
        onRetry={() => void link.refetch()}
        testId="final-run-link-state"
      />,
    );
  const resolved = link.data;
  const status = resolved.status as LinkStatus;
  if (status !== "open" || !resolved.conversation_id || !resolved.elicitation_id)
    return page(
      <DataState
        state="empty"
        line={t(FINAL_RUN_LINK_LINES[status === "open" ? "unknown" : status])}
        testId="final-run-link-state"
      />,
    );
  const conversationId = resolved.conversation_id;
  const elicitationId = resolved.elicitation_id;
  if (declined)
    return page(
      <DataState
        state="empty"
        line={t("finalRunLink.declined")}
        action={
          <a
            data-testid="final-run-link-open-chat"
            href={absolute(conversationHref(conversationId))}
          >
            {t("finalRunLink.openChat")}
          </a>
        }
        testId="final-run-link-state"
      />,
    );
  return page(
    <FinalRunCard
      conversationId={conversationId}
      elicitationId={elicitationId}
      active
      title={(main) => t(finalRunLinkTitleKey(main))}
      footnote={
        resolved.expires_at ? (
          <>
            <Clock aria-hidden="true" className="size-3.5 shrink-0" />
            <span>
              {t("finalRunLink.validUntil", {
                time: formatDateTime(locale, resolved.expires_at),
              })}
            </span>
          </>
        ) : undefined
      }
      onDecline={() =>
        void respondToChatApproval(conversationId, elicitationId, false).then(() =>
          setDeclined(true),
        )
      }
      testId="final-run-link-card"
    />,
  );
}
