import { useMutation } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { type ApiResponse, apiCall } from "@/api/call";
import { startWorkflowRun } from "@/api/workflow-run";
import { absolute, conversationHref } from "@/app/links";
import { createEmptyConversation } from "@/features/chat";
import { AUTOMATION_REFRESH_MS } from "@/features/grants";
import { usePairApprovals } from "@/features/operations";
import type { Translate } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import type { SetupJob } from "./model/setup-model";

function sampleResult(output: unknown, locale: string, t: Translate): string {
  const euro = new Intl.NumberFormat(locale, { style: "currency", currency: "EUR" });
  if (Array.isArray(output) && output.every((item) => typeof item === "string"))
    return output.join("\n");
  const row = Array.isArray(output) && output.length === 1 ? output[0] : output;
  if (row && typeof row === "object") {
    if (typeof row.orders === "number" && typeof row.revenue_eur === "number") {
      return t("setup.sample.numbers", {
        orders: row.orders,
        revenue: euro.format(row.revenue_eur),
      });
    }
    if (Array.isArray(row.completed) && Array.isArray(row.open)) {
      return t("setup.sample.week", {
        completed: row.completed.join(", "),
        open: row.open.join(", "),
      });
    }
    if (typeof row.previous_eur === "number" && typeof row.current_eur === "number") {
      return t("setup.sample.prices", {
        previous: euro.format(row.previous_eur),
        current: euro.format(row.current_eur),
      });
    }
  }
  return JSON.stringify(output, null, 2);
}

export function useSetupSample(job: SetupJob) {
  const { t, locale } = useI18n();
  const conversation = useRef<string | null>(null);
  const approved = useRef<{ workflow_id: string; version_id: string } | null>(null);
  type SampleResponse = ApiResponse<"/v1/conversations", "post">;
  const [reviewTarget, setReviewTarget] = useState<SampleResponse["sample_for_review"]>();
  const [definition, setDefinition] = useState<SampleResponse["sample_to_save"]>();
  const [pairId, setPairId] = useState<string>();
  const pairs = usePairApprovals(
    reviewTarget?.workflow_id ?? "",
    Boolean(pairId && reviewTarget),
    pairId ? { requestId: pairId, interval: AUTOMATION_REFRESH_MS } : undefined,
  );
  const pair = pairId
    ? pairs.items.find(
        (item) =>
          item.id === pairId &&
          item.workflow_version_id === reviewTarget?.version_id &&
          item.execution_environment === "dev",
      )
    : undefined;
  const waiting = Boolean(pairId && (!pair || pair.state === "pending"));
  const runTarget =
    approved.current ??
    (pair?.state === "approved" && pair.authority_id ? reviewTarget : undefined);
  const save = useMutation({
    mutationFn: async () => {
      if (!definition) throw new Error(t("setup.sample.saveFailed"));
      return apiCall("post", "/v1/workflows/drafts", { body: { definition } });
    },
    onSuccess: (draft) => {
      setDefinition(undefined);
      setReviewTarget({
        workflow_id: draft.workflow_id,
        version_id: draft.version_id,
        activation: { expected_current_version_id: null },
      });
    },
  });
  const preview = useMutation({
    mutationFn: async () => {
      if (!conversation.current) {
        const created = await apiCall("post", "/v1/conversations", {
          body: {
            setup_sample: job,
            title: t("setup.sample.title", { job: t(`setup.job.${job}`) }),
          },
        });
        conversation.current = created.conversation.id;
        approved.current = created.approved_sample_run ?? null;
        setReviewTarget(created.sample_for_review);
        setDefinition(created.sample_to_save);
      }
      const result = await apiCall("post", "/v1/conversations/{id}/preview", {
        path: { id: conversation.current },
        body: { environment: "dev", preview_only: true },
      });
      if (
        !result.ok ||
        !result.data ||
        typeof result.data !== "object" ||
        !("final_output" in result.data) ||
        result.data.final_output == null
      )
        throw new Error(t("setup.sample.failed"));
      const output = result.data.final_output;
      return {
        id: conversation.current,
        text: sampleResult(output, locale, t),
      };
    },
  });
  const execution = useRef<string | null>(null);
  const run = useMutation({
    mutationFn: async () => {
      const target = approved.current ?? runTarget;
      if (!target || !conversation.current) throw new Error(t("setup.sample.runFailed"));
      if (!execution.current) {
        const started = await startWorkflowRun(target.workflow_id, "dev", undefined, {
          versionId: target.version_id,
          idempotencyKey: conversation.current,
        });
        execution.current = started.execution_id;
      }
      const chat = await createEmptyConversation({
        target: { workflow_id: target.workflow_id, execution_id: execution.current },
      });
      return conversationHref(chat.id);
    },
    onSuccess: (href) => window.location.assign(absolute(href)),
  });
  return {
    t,
    definition,
    reviewTarget,
    setReviewTarget,
    pairId,
    setPairId,
    pairs,
    pair,
    waiting,
    runTarget,
    save,
    preview,
    run,
    approved,
    execution,
  };
}
