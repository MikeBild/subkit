import { classifyOutcome } from "@shared/offline-queue.ts";
import { useCallback } from "react";
import { submitFeedback } from "@/api/feedback";
import { connectivity } from "@/app/connectivity";
import { useLiveStatus } from "@/app/live-events";
import { useSession } from "@/app/session";
import {
  buildFeedbackBody,
  buildFeedbackDiagnostics,
  clientKindOf,
  desktopFacts,
  diagnosticsAttachment,
  type FeedbackDiagnostics,
  feedbackResponse,
  newFeedbackDraft,
} from "@/features/feedback/model/feedback";
import { runsInstalled } from "@/features/pwa";
import { useI18n } from "@/lib/i18n-context";
import { feedbackBridge, within } from "./desktop-bridge";
import { feedbackQueue } from "./queue";
import { feedbackStore } from "./store";

const DIAGNOSTICS_TIMEOUT_MS = 3000;

function browserPlatform(): string | null {
  const data = (navigator as { userAgentData?: { platform?: string } }).userAgentData;
  return data?.platform || navigator.platform || null;
}

export function useDiagnostics(route: string): () => Promise<FeedbackDiagnostics> {
  const session = useSession();
  const { status, serverVersion } = useLiveStatus();
  const { t } = useI18n();
  const removed = t("feedback.removed");
  return useCallback(async () => {
    const bridge = feedbackBridge();
    const facts = bridge
      ? desktopFacts(await within(bridge.diagnostics(), DIAGNOSTICS_TIMEOUT_MS, null))
      : null;
    return buildFeedbackDiagnostics({
      clientKind: clientKindOf({
        desktop: bridge !== null,
        standalone: runsInstalled(),
      }),
      appVersion: facts?.appVersion ?? session.version,
      platform: facts?.platform ?? browserPlatform(),
      serverVersion: serverVersion ?? session.version,
      connection: status,
      route,
      errors: [...(facts?.errors ?? []), ...feedbackStore().errors(), ...connectivity.log()],
      removed,
    });
  }, [session.version, serverVersion, status, route, removed]);
}

export interface SupportReportInput {
  readonly requestId: string;
  readonly text: string;
  readonly diagnostics: boolean;
  readonly screenshot: string | null;
}

export type SupportReportOutcome =
  | { readonly kind: "sent"; readonly id: string }
  | { readonly kind: "queued" }
  | { readonly kind: "failed" };

export function useSendSupportReport(
  route: string,
): (input: SupportReportInput) => Promise<SupportReportOutcome> {
  const collect = useDiagnostics(route);
  const user_id = useSession().principal.id;
  return useCallback(
    async (input) => {
      let body: ReturnType<typeof buildFeedbackBody> | null = null;
      try {
        const current = input.diagnostics ? await collect() : null;
        const link = connectivity.get();
        body = buildFeedbackBody({
          requestId: input.requestId,
          draft: {
            ...newFeedbackDraft(),
            text: input.text,
            diagnostics: input.diagnostics,
            screenshot: input.screenshot,
            screenshotIncluded: input.screenshot !== null,
          },
          diagnostics: current,
          diagnosticsFile: current
            ? diagnosticsAttachment(current, { traceId: link.traceId, connectionCause: link.cause })
            : null,
          createdAt: new Date().toISOString(),
        });
        const submitted = await submitFeedback(body);
        return { kind: "sent", id: submitted.id };
      } catch (error) {
        const transient = classifyOutcome(feedbackResponse(error)).kind === "retry";
        const identity = { server: window.location.origin, user_id };
        if (body && transient && (await feedbackQueue().add(identity, input.requestId, body)))
          return { kind: "queued" };
        feedbackStore().recordError(error, new Date());
        return { kind: "failed" };
      }
    },
    [collect, user_id],
  );
}

export function captureSupportScreenshot(): Promise<string | null> {
  const bridge = feedbackBridge();
  return bridge
    ? within(bridge.captureWindow(), DIAGNOSTICS_TIMEOUT_MS, null)
    : Promise.resolve(null);
}

export function supportScreenshotAvailable(): boolean {
  return feedbackBridge() !== null;
}
