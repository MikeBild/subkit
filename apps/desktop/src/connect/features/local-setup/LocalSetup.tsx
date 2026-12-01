import { Button } from "@ui/atoms/button";
import { IconTile } from "@ui/atoms/icon-tile";
import { Input } from "@ui/atoms/input";
import { Label } from "@ui/atoms/label";
import { Panel, Pill } from "@ui/atoms/pill";
import { Skel } from "@ui/atoms/skeleton";
import { Switch } from "@ui/atoms/switch";
import { ErrorNotice, FieldError } from "@ui/molecules/error-notice";
import { SettingsRow } from "@ui/molecules/settings-row";
import { StepFooter } from "@ui/molecules/step-footer";
import { Building2, Cpu, Database, Folder, User } from "lucide-react";
import { useSignIn } from "../../adapter/index.ts";
import {
  canContinue,
  ERROR_CODES,
  errorCopy,
  PHASE_LABEL,
  STEP_LABEL,
  stepName,
} from "./local-setup-model.ts";
import { useLocalSetup } from "./use-local-setup.ts";

const STEP_ICON = [Folder, User, Cpu] as const;
const PHASE_ICON = {
  database: Database,
  engine: Cpu,
  workspace: Building2,
} as const;
export function LocalSetup() {
  const { s, form, a } = useLocalSetup();
  const { main, t, dispatch } = useSignIn();
  const current = stepName(s.step);
  const unfinishedPhase =
    s.step === 2 ? s.rows.find((row) => row.state !== "done")?.phase : undefined;
  const copy = s.error ? errorCopy(s.error, unfinishedPhase) : null;
  return (
    <div>
      <div className="mb-4 flex items-center gap-3">
        <IconTile icon={STEP_ICON[s.step] ?? Cpu} size="lg" />
        <h1 className="text-2xl font-semibold">
          {t(s.starting ? "workspace.starting" : STEP_LABEL[current])}
        </h1>
      </div>
      <div className="min-h-[440px]">
        {s.step === 0 && (
          <>
            <Panel>
              <p className="break-all font-mono text-sm">{s.folder}</p>
            </Panel>
            <Button
              data-testid="local-folder-choose"
              variant="outline"
              className="mt-4"
              disabled={s.working}
              onClick={a.pickFolder}
            >
              <Folder className="size-4" aria-hidden />
              {t("workspace.chooseFolder")}
            </Button>
            <div className="min-h-16">
              {s.folderRefusal && (
                <FieldError testId="local-folder-error">{t("workspace.folderError")}</FieldError>
              )}
            </div>
          </>
        )}
        {s.step === 1 && (
          <div className="flex flex-col gap-4">
            <div>
              <Label htmlFor="local-name">{t("workspace.name")}</Label>
              <Input
                data-testid="local-name"
                id="local-name"
                autoComplete="name"
                value={form.name}
                onChange={(event) => a.edit({ field: "name", value: event.target.value })}
                className="mt-2"
              />
            </div>
          </div>
        )}
        {s.step === 2 && (
          <>
            <Panel className="divide-y py-1">
              {s.rows.map((row) => (
                <div key={row.phase} className="flex h-16 items-center gap-3">
                  <IconTile icon={PHASE_ICON[row.phase]} size="md" />
                  <span className="flex-1">{t(PHASE_LABEL[row.phase])}</span>
                  <div className="w-28" aria-live="polite">
                    {row.state === "done" ? (
                      <Pill tone="success">{t("workspace.done")}</Pill>
                    ) : row.state === "active" ? (
                      <Skel.Line />
                    ) : (
                      <span className="block h-6" />
                    )}
                  </div>
                </div>
              ))}
            </Panel>
            <p className="mt-4 text-xs text-muted-foreground">{t("workspace.hint")}</p>
            {!s.starting && (
              <Panel className="mt-4 px-3 py-0">
                <SettingsRow id="local-login" label={t("workspace.openAtLogin")}>
                  <Switch
                    data-testid="local-open-at-login"
                    id="local-login"
                    checked={main?.settings.launchAtLogin ?? false}
                    onCheckedChange={(checked) =>
                      dispatch({
                        type: "ChangeSettings",
                        patch: { launchAtLogin: checked },
                      })
                    }
                  />
                </SettingsRow>
              </Panel>
            )}
            <div className="mt-4 min-h-40">
              {main?.local.modelTools === false && !s.error && (
                <ErrorNotice
                  testId="local-model-tools"
                  tone="warning"
                  kind="model_tools_missing"
                  title={t("workspace.modelTools.title")}
                  body={t("workspace.modelTools.body")}
                />
              )}
              {copy && s.error && (
                <ErrorNotice
                  testId="local-error"
                  kind={ERROR_CODES[s.error]}
                  title={t(copy.title)}
                  body={copy.body ? t(copy.body) : undefined}
                  primary={{
                    label: t(
                      copy.remedy === "port"
                        ? "workspace.err.port.action"
                        : copy.remedy === "folder" && !s.starting
                          ? "workspace.chooseFolder"
                          : "err.retry",
                    ),
                    onClick: copy.remedy === "folder" && !s.starting ? a.back : a.retry,
                  }}
                  secondary={{
                    label: t("report.copy"),
                    onClick: a.copyDiagnostics,
                  }}
                  actions={
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      data-testid="local-error-logs"
                      onClick={a.openLogs}
                    >
                      {t("startup.openLogs")}
                    </Button>
                  }
                />
              )}
            </div>
          </>
        )}
      </div>
      <StepFooter
        testId="local"
        back={s.starting ? undefined : a.back}
        backLabel={t("common.back")}
        nextLabel={t("common.next")}
        label={s.step === 2 ? t("workspace.done") : undefined}
        disabled={!canContinue(s, form)}
        next={a.next}
      />
    </div>
  );
}
