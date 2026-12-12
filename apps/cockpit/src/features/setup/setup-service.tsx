import { useQuery } from "@tanstack/react-query";
import { Skeleton } from "@ui/atoms/skeleton";
import { useState } from "react";
import { apiCall } from "@/api/call";
import { absolute, connectorHref } from "@/app/links";
import { useSession } from "@/app/session";
import { Button, DataState } from "@/components/cockpit/patterns";
import { CreateConnectorDialog } from "@/features/connectors";
import { useI18n } from "@/lib/i18n-context";
import { isSetupJob, JOB_MARK, SERVICE_NAMES, type SetupAnswers } from "./model/setup-model";

export function SetupService({
  job,
  busy,
  persist,
}: {
  job: SetupAnswers["job"];
  busy: boolean;
  persist(next: () => void): void;
}) {
  const { t } = useI18n();
  const { permissions } = useSession();
  const [open, setOpen] = useState(false);
  const service = isSetupJob(job) ? JOB_MARK[job] : null;
  const slug = service === "gmail" ? "google-gmail" : service;
  const allowed = permissions.includes("connector:read");
  const matches = useQuery({
    queryKey: ["connectors", "setup", slug, "dev"],
    enabled: Boolean(slug && allowed),
    queryFn: async () => {
      const items = [];
      let offset = 0;
      for (;;) {
        const page = await apiCall("get", "/v1/connectors", {
          query: {
            template_slug: slug ?? undefined,
            environment: "dev",
            sort: "name",
            limit: 100,
            offset,
          },
        });
        items.push(
          ...page.items.filter((item) => item.template_slug === slug && item.environment === "dev"),
        );
        offset += page.items.length;
        if (!page.items.length || offset >= page.total) return items;
      }
    },
  });
  if (!service || !slug || !allowed) return null;
  if (matches.isError)
    return (
      <DataState
        state="error"
        line={t("setup.connection.failed", { service: SERVICE_NAMES[service] })}
        onRetry={() => void matches.refetch()}
      />
    );
  if (!matches.data)
    return (
      <DataState
        state="loading"
        line={t("platform.inProgress")}
        className="mt-3 flex flex-wrap gap-2"
        skeleton={<Skeleton className="h-10 w-40 rounded-control" />}
      />
    );
  const items = matches.data;
  if (items.length)
    return (
      <div className="mt-3 flex flex-wrap gap-2">
        {items.map((item) => (
          <Button
            key={item.id}
            data-testid={`setup-open-connector-${item.id}`}
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => persist(() => window.location.assign(absolute(connectorHref(item.id))))}
          >
            {t("setup.connection.open", { name: item.display_name })}
          </Button>
        ))}
      </div>
    );
  if (!permissions.includes("connector:write")) return null;
  return (
    <div className="mt-3">
      <Button
        variant="outline"
        size="sm"
        disabled={busy}
        onClick={() => persist(() => setOpen(true))}
        data-testid="setup-connect-service"
      >
        {t("setup.connection.connect", { service: SERVICE_NAMES[service] })}
      </Button>
      {open && (
        <CreateConnectorDialog
          open
          onOpenChange={setOpen}
          start={{ way: "template", template: slug }}
          canChat={permissions.includes("conversation:write")}
          onCreated={() => void matches.refetch()}
          environment="dev"
        />
      )}
    </div>
  );
}
