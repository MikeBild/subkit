import { absolute, conversationHref } from "@/app/links";
import { Button, DataState, SectionHeading } from "@/components/cockpit/patterns";
import { GrantWorkflowAuthority } from "@/features/grants";
import type { SetupJob } from "./model/setup-model";
import { useSetupSample } from "./use-setup-sample";

export function SetupSample({
  job,
  busy = false,
  persist = (next) => next(),
  label,
  quiet = false,
}: {
  job: SetupJob;
  busy?: boolean;
  persist?(next: () => void): void;
  label?: string;
  quiet?: boolean;
}) {
  const {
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
  } = useSetupSample(job);
  if (preview.isError)
    return (
      <DataState
        state="error"
        line={t("setup.sample.failed")}
        error={preview.error}
        onRetry={() => preview.mutate()}
        testId="setup-sample-error"
      />
    );
  if (preview.data) {
    const { text, id } = preview.data;
    return (
      <section className="mt-3" aria-live="polite" data-testid="setup-sample-result">
        <SectionHeading>{t("setup.sample.result")}</SectionHeading>
        <p className="my-2 whitespace-pre-line break-words text-sm">{text}</p>
        {definition && (
          <Button
            data-testid="setup-sample-save"
            size="sm"
            pending={save.isPending}
            disabled={busy}
            onClick={() => save.mutate()}
          >
            {t("reviewWorkflow.saveDraft")}
          </Button>
        )}
        {save.isError && (
          <DataState state="error" line={t("setup.sample.saveFailed")} error={save.error} />
        )}
        {pairId && !pairs.loading && (pairs.failed || !pair) && (
          <DataState
            state="error"
            line={t("setup.sample.pairUnavailable")}
            onRetry={() => void pairs.refresh()}
          />
        )}
        {pair && <p className="my-2 text-sm">{t(`ops.pair.state.${pair.state}`)}</p>}
        {reviewTarget && !waiting && !runTarget && (
          <GrantWorkflowAuthority
            workflowId={reviewTarget.workflow_id}
            versionId={reviewTarget.version_id}
            initialEnvironment="dev"
            disabled={busy}
            activation={reviewTarget.activation}
            onPairRequested={setPairId}
            onCompleted={() => {
              if (reviewTarget.activation)
                setReviewTarget({
                  workflow_id: reviewTarget.workflow_id,
                  version_id: reviewTarget.version_id,
                });
            }}
            onSetupGrant={(versionId, start) => {
              if (versionId !== reviewTarget.version_id) return;
              approved.current = reviewTarget;
              setReviewTarget(undefined);
              if (start) persist(() => run.mutate());
            }}
          />
        )}
        {runTarget && (
          <Button
            size="sm"
            pending={run.isPending}
            disabled={busy}
            data-testid="setup-sample-start"
            onClick={() => persist(() => run.mutate())}
          >
            {t(execution.current ? "setup.sample.openRun" : "setup.sample.start")}
          </Button>
        )}
        {run.isError && (
          <DataState
            state="error"
            line={t(execution.current ? "setup.sample.chatFailed" : "setup.sample.runFailed")}
            error={run.error}
          />
        )}
        <Button
          variant="outline"
          size="sm"
          data-testid="setup-sample-chat"
          disabled={busy || run.isPending}
          onClick={() => persist(() => window.location.assign(absolute(conversationHref(id))))}
        >
          {t("setup.sample.chat")}
        </Button>
      </section>
    );
  }
  return (
    <Button
      className={quiet ? "h-auto px-0 text-muted-foreground hover:text-foreground" : "mt-3"}
      variant={quiet ? "link" : "outline"}
      size="sm"
      pending={preview.isPending}
      disabled={busy}
      onClick={() => preview.mutate()}
      data-testid="setup-sample"
    >
      {label ?? t("setup.sample.try")}
    </Button>
  );
}
