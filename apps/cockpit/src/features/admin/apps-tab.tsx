import type { DataTableColumn } from "@ui/lib/table";
import { RowName } from "@ui/organisms/data-table";
import { useState } from "react";
import { RecordTable } from "@/components/cockpit/record-table";
import { MISSING, tableColumns } from "@/components/cockpit/table-columns";
import { useI18n } from "@/lib/i18n-context";
import { AppSheet, ReadinessBadge } from "./app-sheet";
import { environmentLabel, useApps } from "./apps-data";
import { type AppSummary, appFailingSummary } from "./model/apps-model";
import { SectionList } from "./parts";

export function AppsTab() {
  const { t, tn, dateTime } = useI18n();
  const query = useApps();
  const items = query.data?.items ?? [];
  const [openedId, setOpenedId] = useState<string | null>(null);
  const columns: DataTableColumn<AppSummary>[] = (() => {
    const column = tableColumns<AppSummary>({ t, dateTime });
    return [
      column.custom(
        "id",
        t("apps.column.app"),
        (app, index) => (
          <span className="block truncate" data-testid={`apps-list-${index}-name`}>
            <RowName>{app.id}</RowName>
          </span>
        ),
        { width: "w-[30%]", ownsRowLink: true },
      ),
      column.custom(
        "environment",
        t("apps.column.environment"),
        (row) => (row.settings ? environmentLabel(row.settings.execution_environment, t) : MISSING),
        { width: "w-[20%]" },
      ),
      column.custom("users", t("apps.column.users"), (row) => row.users.count, {
        width: "w-[20%]",
      }),
      column.custom(
        "readiness",
        t("apps.column.readiness"),
        (row, index) => (
          <span title={appFailingSummary(row.failing_checks, t) || undefined}>
            <ReadinessBadge app={row} testId={`apps-list-${index}-readiness`} />
          </span>
        ),
        { width: "w-[30%]" },
      ),
    ];
  })();
  return (
    <div data-testid="apps-section">
      <SectionList
        name="apps"
        help={t("apps.help")}
        resource={t("people.section.apps")}
        query={query}
        emptyLine={t("apps.empty")}
        summary={tn("apps.summary", items.length)}
      >
        <RecordTable
          collectionId="apps-list"
          columns={columns}
          pending={query.isPending}
          data={items}
          onOpen={(row) => setOpenedId(row.id)}
          rowLabel={(row) => t("apps.openRow", { id: row.id })}
        />
      </SectionList>
      <AppSheet appId={openedId} onClose={() => setOpenedId(null)} />
    </div>
  );
}
