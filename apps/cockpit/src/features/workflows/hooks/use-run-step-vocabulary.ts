import { useMemo } from "react";
import { useSession } from "@/app/session";
import { useNameIndex } from "@/app/use-decisions";
import { connectorService, useConnectorRecords } from "@/features/connectors";
import { useI18n } from "@/lib/i18n-context";
import { stepDefinitionsOf } from "../model";
import { type RunStepVocabulary, runStepVocabulary } from "../model/run-step-vocabulary";
import { useCurrentVersionDag } from "../ui/workflow-versions";

export function useRunStepVocabulary(run: {
  workflow_id?: string | null | undefined;
  workflow_version_id?: string | null | undefined;
}): RunStepVocabulary {
  const { t } = useI18n();
  const session = useSession();
  const records = useConnectorRecords();
  const names = useNameIndex(session.permissions, true);
  const version = useCurrentVersionDag(
    run.workflow_id ?? "",
    run.workflow_version_id,
    null,
    session.permissions.includes("workflow:read"),
  );
  const definitions = useMemo(() => stepDefinitionsOf(version.data), [version.data]);
  return runStepVocabulary(
    {
      definitions,
      connectorNames: names.connector,
      serviceOf: (id) => {
        const record = records.find((item) => item.id === id);
        return record ? connectorService(record) : null;
      },
    },
    t,
  );
}
