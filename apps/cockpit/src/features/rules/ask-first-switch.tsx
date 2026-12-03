import { Panel } from "@ui/atoms/pill";
import { absolute } from "@/app/links";
import { SwitchField } from "@/components/cockpit/patterns";
import { reportFailure } from "@/lib/action-failure";
import { useI18n } from "@/lib/i18n-context";
import { useAskFirst } from "./use-ask-first";

export const MCP_CHANGES_SETTING_PATH = "/settings?area=workspace#mcp-change-approvals";

export function AskFirstSwitch() {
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
          checked={askFirst && !followsWorkspace}
          disabled={!ready || saving}
          onChange={change}
          testId="settings-rules-ask-first-switch"
        />
        {followsWorkspace ? (
          <p
            className="mt-3 text-sm text-muted-foreground"
            data-testid="settings-rules-ask-first-follows-workspace"
          >
            {t("rules.askFirst.followsWorkspace")}{" "}
            <a
              className="underline"
              href={absolute(MCP_CHANGES_SETTING_PATH)}
              data-testid="settings-rules-ask-first-open-workspace"
            >
              {t("rules.askFirst.openWorkspace")}
            </a>
          </p>
        ) : null}
      </Panel>
    </div>
  );
}
