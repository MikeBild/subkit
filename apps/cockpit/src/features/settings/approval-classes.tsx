import { ErrorNotice } from "@ui/molecules/error-notice";
import { SegmentedControl } from "@ui/molecules/segmented-control";
import { SettingsRowSkeleton } from "@ui/molecules/settings-row";
import { useEffect, useRef } from "react";
import { Loadable, SectionHeading } from "@/components/cockpit/patterns";
import { errorRows } from "@/lib/error-rows";
import type { TranslationKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import { EXTERNAL_APPROVALS_ANCHOR } from "./external-approvals";
import {
  type ApprovalClassesView,
  type ApprovalMode,
  type PresetProfile,
  type SwitchableClass,
  useApprovalClasses,
} from "./use-approval-classes";

export { APPROVAL_CLASSES_ANCHOR } from "@shared/approval-classes";

import { APPROVAL_CLASSES_ANCHOR } from "@shared/approval-classes";

export const PRESET_PROFILES = ["careful", "standard", "quick"] as const;
export const SWITCHABLE_ROWS = [
  "subkit_changes",
  "sign_in",
  "connector_changes",
  "settings_rights",
  "runs",
  "delete_revoke",
] as const satisfies readonly SwitchableClass[];
export const FIXED_ROWS = ["credentials", "device_sensitive"] as const;
export const LINKED_ROWS = ["external", "egress"] as const;

type FixedRow = (typeof FIXED_ROWS)[number];
type LinkedRow = (typeof LINKED_ROWS)[number];

const KIND: Record<
  SwitchableClass | FixedRow,
  { label: TranslationKey; examples: TranslationKey }
> = {
  subkit_changes: {
    label: "workspace.approvalClasses.kind.subkit_changes",
    examples: "workspace.approvalClasses.examples.subkit_changes",
  },
  sign_in: {
    label: "workspace.approvalClasses.kind.sign_in",
    examples: "workspace.approvalClasses.examples.sign_in",
  },
  connector_changes: {
    label: "workspace.approvalClasses.kind.connector_changes",
    examples: "workspace.approvalClasses.examples.connector_changes",
  },
  settings_rights: {
    label: "workspace.approvalClasses.kind.settings_rights",
    examples: "workspace.approvalClasses.examples.settings_rights",
  },
  runs: {
    label: "workspace.approvalClasses.kind.runs",
    examples: "workspace.approvalClasses.examples.runs",
  },
  delete_revoke: {
    label: "workspace.approvalClasses.kind.delete_revoke",
    examples: "workspace.approvalClasses.examples.delete_revoke",
  },
  credentials: {
    label: "workspace.approvalClasses.kind.credentials",
    examples: "workspace.approvalClasses.examples.credentials",
  },
  device_sensitive: {
    label: "workspace.approvalClasses.kind.device_sensitive",
    examples: "workspace.approvalClasses.examples.device_sensitive",
  },
};
const LINKED: Record<LinkedRow, { label: TranslationKey; examples: TranslationKey }> = {
  external: {
    label: "workspace.approvalClasses.linked.external",
    examples: "workspace.approvalClasses.linked.externalExamples",
  },
  egress: {
    label: "workspace.approvalClasses.linked.egress",
    examples: "workspace.approvalClasses.linked.egressExamples",
  },
};
const PROFILE: Record<
  ApprovalClassesView["profile"],
  { label: TranslationKey; hint: TranslationKey }
> = {
  careful: {
    label: "workspace.approvalClasses.profile.careful",
    hint: "workspace.approvalClasses.profileHint.careful",
  },
  standard: {
    label: "workspace.approvalClasses.profile.standard",
    hint: "workspace.approvalClasses.profileHint.standard",
  },
  quick: {
    label: "workspace.approvalClasses.profile.quick",
    hint: "workspace.approvalClasses.profileHint.quick",
  },
  custom: {
    label: "workspace.approvalClasses.profile.custom",
    hint: "workspace.approvalClasses.profileHint.custom",
  },
};
const MODE: Record<ApprovalMode, TranslationKey> = {
  ask: "workspace.approvalClasses.mode.ask",
  allow: "workspace.approvalClasses.mode.allow",
};

export function ApprovalClasses({ tenant }: { tenant: string }) {
  const { t } = useI18n();
  const control = useApprovalClasses(tenant);
  const anchor = useRef<HTMLDivElement>(null);
  const ready = control.view !== null;
  useEffect(() => {
    if (ready && window.location.hash === `#${APPROVAL_CLASSES_ANCHOR}`)
      anchor.current?.scrollIntoView({ block: "start" });
  }, [ready]);
  if (!control.view)
    return control.loadFailed ? (
      <p role="status" className="mt-6 text-sm text-muted-foreground">
        {t("workspace.approvalClasses.loadFailed")}
      </p>
    ) : (
      <Loadable loading className="mt-6" skeleton={<SettingsRowSkeleton icon />}>
        {null}
      </Loadable>
    );
  return (
    <div ref={anchor}>
      <ApprovalClassesPanel
        view={control.view}
        busy={control.saving}
        error={control.saveError}
        onProfile={control.chooseProfile}
        onMode={control.setMode}
        onRetry={control.retry}
      />
    </div>
  );
}

const CELL = "py-3 pr-3 align-top";
const NAME = "text-sm font-medium";
const EXAMPLE = "text-xs text-muted-foreground";

export function ApprovalClassesPanel({
  view,
  busy,
  error,
  onProfile,
  onMode,
  onRetry,
}: {
  view: ApprovalClassesView;
  busy: boolean;
  error: unknown;
  onProfile: (profile: PresetProfile) => void;
  onMode: (kind: SwitchableClass, mode: ApprovalMode) => void;
  onRetry: () => void;
}) {
  const { t } = useI18n();
  const titleId = `${APPROVAL_CLASSES_ANCHOR}-title`;
  return (
    <section
      id={APPROVAL_CLASSES_ANCHOR}
      aria-labelledby={titleId}
      className="mt-6 flex scroll-mt-6 flex-col gap-3"
      data-testid="approval-classes"
    >
      <div className="flex flex-col gap-1">
        <SectionHeading id={titleId}>{t("workspace.approvalClasses.title")}</SectionHeading>
        <p className="text-sm text-muted-foreground">{t("workspace.approvalClasses.intro")}</p>
      </div>
      <div className="flex flex-col gap-2">
        <SegmentedControl
          label={t("workspace.approvalClasses.profileLabel")}
          testId="approval-classes-profile"
          disabled={busy}
          value={view.profile}
          onValueChange={(next) => {
            const preset = PRESET_PROFILES.find((profile) => profile === next);
            if (preset && preset !== view.profile) onProfile(preset);
          }}
          options={PRESET_PROFILES.map((profile) => ({
            value: profile,
            label: t(PROFILE[profile].label),
            testId: `approval-classes-profile-${profile}`,
          }))}
        />
        <p
          className="text-sm text-muted-foreground"
          role="status"
          data-testid="approval-classes-profile-hint"
        >
          {view.profile === "custom" ? (
            <span className="font-medium text-foreground">{t(PROFILE.custom.label)}: </span>
          ) : null}
          {t(PROFILE[view.profile].hint)}
        </p>
      </div>
      <div className="overflow-x-auto rounded-lg border px-3">
        <table className="w-full min-w-[32rem] border-collapse text-left">
          <caption className="sr-only">{t("workspace.approvalClasses.title")}</caption>
          <thead>
            <tr className="border-b text-xs text-muted-foreground">
              <th scope="col" className="py-2 pr-3 font-medium">
                {t("workspace.approvalClasses.column.kind")}
              </th>
              <th scope="col" className="py-2 font-medium">
                {t("workspace.approvalClasses.column.mode")}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {SWITCHABLE_ROWS.map((kind) => (
              <tr
                key={kind}
                data-testid={`approval-classes-row-${kind}`}
                data-mode={view.classes[kind]}
              >
                <th scope="row" className={`${CELL} font-normal`}>
                  <span className={NAME}>{t(KIND[kind].label)}</span>
                  <span className={`block ${EXAMPLE}`}>{t(KIND[kind].examples)}</span>
                  {kind === "delete_revoke" && view.classes[kind] === "allow" ? (
                    <span
                      role="status"
                      className="mt-1 block text-xs text-destructive"
                      data-testid="approval-classes-delete-warning"
                    >
                      {t("workspace.approvalClasses.deleteWarning")}
                    </span>
                  ) : null}
                </th>
                <td className="py-3 align-top">
                  <SegmentedControl
                    label={t(KIND[kind].label)}
                    testId={`approval-classes-mode-${kind}`}
                    disabled={busy}
                    value={view.classes[kind]}
                    onValueChange={(next) => {
                      if ((next === "ask" || next === "allow") && next !== view.classes[kind])
                        onMode(kind, next);
                    }}
                    options={(["ask", "allow"] as const).map((mode) => ({
                      value: mode,
                      label: t(MODE[mode]),
                      testId: `approval-classes-mode-${kind}-${mode}`,
                    }))}
                  />
                </td>
              </tr>
            ))}
            {LINKED_ROWS.map((row) => (
              <tr key={row} data-testid={`approval-classes-linked-${row}`}>
                <th scope="row" className={`${CELL} font-normal`}>
                  <span className={NAME}>{t(LINKED[row].label)}</span>
                  <span className={`block ${EXAMPLE}`}>{t(LINKED[row].examples)}</span>
                </th>
                <td className="py-3 align-top text-sm">
                  <a
                    className="underline underline-offset-2"
                    href={`#${EXTERNAL_APPROVALS_ANCHOR}`}
                    data-testid={`approval-classes-linked-${row}-open`}
                  >
                    {t("workspace.approvalClasses.linked.perConnector")}
                  </a>
                </td>
              </tr>
            ))}
            {FIXED_ROWS.map((kind) => (
              <tr
                key={kind}
                className="text-muted-foreground"
                data-testid={`approval-classes-fixed-${kind}`}
              >
                <th scope="row" className={`${CELL} font-normal`}>
                  <span className={NAME}>{t(KIND[kind].label)}</span>
                  <span className={`block ${EXAMPLE}`}>{t(KIND[kind].examples)}</span>
                </th>
                <td className="py-3 align-top text-sm">
                  {t("workspace.approvalClasses.alwaysAsks")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">{t("workspace.approvalClasses.askFirstNote")}</p>
      {error ? (
        <ErrorNotice
          testId="approval-classes-failed"
          kind="settingNotSaved"
          title={t("workspace.approvalClasses.failed")}
          body={t("workspace.approvalClasses.failedBody")}
          primary={{
            label: t("pattern.retry"),
            onClick: onRetry,
            testId: "approval-classes-retry",
          }}
          rows={errorRows(error, t)}
        />
      ) : null}
    </section>
  );
}
