import type { components } from "@cli-core/engine-api/openapi";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { apiCall } from "@/api/call";
import { ApiError } from "@/api/client";
import { runHref, WORKFLOW_RUN_ANCHOR, workflowHref } from "@/app/links";
import { reportFailure } from "@/lib/action-failure";
import type { TranslationKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import { type HeldRunResolution, heldRunRelease, heldRunResolution } from "../model/held-run";
import { rerunFailureText } from "../model/runs-model";

type Execution = components["schemas"]["Execution"];

export interface HeldRunAction {
  kind: Exclude<HeldRunResolution, "confirm"> | "sent";
  labelKey: TranslationKey;
  hintKey: TranslationKey | null;
  pending: boolean;
  run(): void;
}

export function useHeldRunAction(
  run: Execution,
  options: { held: boolean; canRun: boolean; canReadWorkflows: boolean },
  navigate: (href: string) => void,
): HeldRunAction | null {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const workflowId = run.workflow_id;
  const enabled = options.held && options.canRun && options.canReadWorkflows && !!workflowId;
  const workflow = useQuery({
    queryKey: ["workflow", workflowId ?? "", "held-run-authority"],
    enabled,
    queryFn: () => apiCall("get", "/v1/workflows/{id}", { path: { id: workflowId ?? "" } }),
  });
  const children = useQuery({
    queryKey: ["runs", "released", run.id],
    enabled: options.held,
    queryFn: () =>
      apiCall("get", "/v1/executions", { query: { parent_execution_id: run.id, limit: 20 } }),
  });
  const sent = heldRunRelease(children.data?.items);
  const release = useMutation({
    mutationKey: ["run-release", run.id],
    mutationFn: () =>
      apiCall("post", "/v1/executions/{id}/rerun", {
        path: { id: run.id },
        body: { async: true, hold_writes: false },
      }),
    onSuccess: async (result) => {
      toast.success(t("runs.rerun.started"));
      await queryClient.invalidateQueries({ queryKey: ["runs"] });
      navigate(runHref(result.execution_id));
    },
    onError: (error) =>
      reportFailure(rerunFailureText(error instanceof ApiError ? error : null, t), error),
  });
  if (sent)
    return {
      kind: "sent",
      labelKey: "runs.held.sentOpen",
      hintKey: "runs.held.sentHint",
      pending: false,
      run: () => navigate(runHref(sent)),
    };
  if (!enabled || !workflow.data || !workflowId) return null;
  const kind = heldRunResolution(run, workflow.data);
  if (kind === "confirm") return null;
  if (kind === "send")
    return {
      kind,
      labelKey: "runs.held.send",
      hintKey: "runs.held.sendHint",
      pending: release.isPending,
      run: () => release.mutate(),
    };
  return {
    kind,
    labelKey: "wfc.run",
    hintKey: null,
    pending: false,
    run: () => navigate(`${workflowHref(workflowId)}#${WORKFLOW_RUN_ANCHOR}`),
  };
}
