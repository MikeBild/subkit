import { Panel } from "@ui/atoms/pill";
import { absolute } from "@/app/links";
import { SwitchField } from "@/components/cockpit/patterns";
import { reportFailure } from "@/lib/action-failure";
import { useI18n } from "@/lib/i18n-context";
import { useAskFirst } from "./use-ask-first";

export const APPROVAL_CLASSES_SETTING_PATH = "/settings?area=rules#approval-classes";

export function AskFirstSwitch({ workspaceLink = false }: { workspaceLink?: boolean }) {
  const { t } = useI18n();
  const { askFirst, followsWorkspace, ready, saving, change } = useAskFirst((error) =>
    reportFailure(t("rules.askFirst.failed"), error),
  );
  return (
    <div data-testid="settings-rules-ask-first">
      <Panel className="p-4">
        <SwitchField
          label={t("rules.askFirst.label")}
          help={t("rules.askFirst.hint")}
          checked={askFirst}
          disabled={!ready || saving}
          onChange={change}
          testId="settings-rules-ask-first-switch"
        />
        {!ready ? null : followsWorkspace ? (
          <p
            className="mt-3 text-sm text-muted-foreground"
            data-testid="settings-rules-ask-first-follows-workspace"
          >
            {t("rules.askFirst.followsWorkspace")}
            {workspaceLink ? (
              <>
                {" "}
                <a
                  className="underline underline-offset-2"
                  href={absolute(APPROVAL_CLASSES_SETTING_PATH)}
                  data-testid="settings-rules-ask-first-open-workspace"
                >
                  {t("rules.askFirst.openWorkspace")}
                </a>
              </>
            ) : null}
          </p>
        ) : (
          <p
            className="mt-3 text-sm text-muted-foreground"
            data-testid="settings-rules-ask-first-chosen"
          >
            {t("rules.askFirst.chosen")}{" "}
            <button
              type="button"
              className="underline underline-offset-2 disabled:opacity-50"
              disabled={saving}
              onClick={() => change(null)}
              data-testid="settings-rules-ask-first-follow-workspace"
            >
              {t("rules.askFirst.followWorkspace")}
            </button>
          </p>
        )}
      </Panel>
    </div>
  );
}
