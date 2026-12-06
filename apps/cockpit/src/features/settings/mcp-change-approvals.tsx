import { SettingsRowsSkeleton } from "@ui/atoms/skeleton";
import { ErrorNotice } from "@ui/molecules/error-notice";
import { SettingsRow } from "@ui/molecules/settings-row";
import { Bot } from "lucide-react";
import { useEffect, useRef } from "react";
import { Loadable, Switch } from "@/components/cockpit/patterns";
import { errorRows } from "@/lib/error-rows";
import { useI18n } from "@/lib/i18n-context";
import { RowLabel } from "./ui/settings-guided";
import { useMcpChangeApprovals } from "./use-mcp-change-approvals";

export const MCP_CHANGES_ANCHOR = "mcp-change-approvals";

export function McpChangeApprovals({ tenant }: { tenant: string }) {
  const { t } = useI18n();
  const control = useMcpChangeApprovals(tenant);
  const anchor = useRef<HTMLDivElement>(null);
  const ready = control.view !== null;
  useEffect(() => {
    if (ready && window.location.hash === `#${MCP_CHANGES_ANCHOR}`)
      anchor.current?.scrollIntoView({ block: "center" });
  }, [ready]);
  if (!control.view)
    return control.loadFailed ? (
      <p role="status" className="mt-6 text-sm text-muted-foreground">
        {t("workspace.mcpChanges.loadFailed")}
      </p>
    ) : (
      <Loadable loading className="mt-6" skeleton={<SettingsRowsSkeleton rows={2} />}>
        {null}
      </Loadable>
    );
  return (
    <div ref={anchor}>
      <McpChangeApprovalsPanel
        on={control.view.without_grant}
        busy={control.saving}
        error={control.saveError}
        onChange={control.change}
        onRetry={control.retry}
      />
    </div>
  );
}

export function McpChangeApprovalsPanel({
  on,
  busy,
  error,
  onChange,
  onRetry,
}: {
  on: boolean;
  busy: boolean;
  error: unknown;
  onChange: (on: boolean) => void;
  onRetry: () => void;
}) {
  const { t } = useI18n();
  const id = `${MCP_CHANGES_ANCHOR}-switch`;
  return (
    <section id={MCP_CHANGES_ANCHOR} className="mt-6 scroll-mt-6">
      <SettingsRow
        id={id}
        icon={Bot}
        rawLabel
        label={
          <RowLabel
            id={id}
            label={t("workspace.mcpChanges.label")}
            help={
              <>
                <span className="block">{t("workspace.mcpChanges.covers")}</span>
                <span className="mt-1 block">{t("workspace.mcpChanges.alwaysAsks")}</span>
              </>
            }
            testId="settings-mcp-changes"
          />
        }
        hint={t(on ? "workspace.mcpChanges.on" : "workspace.mcpChanges.off")}
        testId="settings-mcp-changes"
        below={
          error ? (
            <ErrorNotice
              testId="settings-mcp-changes-failed"
              kind="settingNotSaved"
              title={t("workspace.mcpChanges.failed")}
              body={t("workspace.mcpChanges.failedBody")}
              primary={{
                label: t("pattern.retry"),
                onClick: onRetry,
                testId: "settings-mcp-changes-retry",
              }}
              rows={errorRows(error, t)}
            />
          ) : undefined
        }
      >
        <Switch
          id={id}
          checked={on}
          disabled={busy}
          onCheckedChange={onChange}
          data-testid="settings-mcp-changes-switch"
        />
      </SettingsRow>
    </section>
  );
}
