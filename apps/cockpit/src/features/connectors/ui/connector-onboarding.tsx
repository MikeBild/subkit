import { useQuery } from "@tanstack/react-query";
import { Skeleton } from "@ui/atoms/skeleton";
import { cn } from "@ui/lib/utils";
import { Search } from "lucide-react";
import { useMemo, useState } from "react";
import {
  Button,
  DataState,
  Input,
  OnboardingFrame,
  SectionHeading,
  TemplateCard,
  TemplateGrid,
} from "@/components/cockpit/patterns";
import {
  fetchTemplates,
  sortedTemplates,
  TEMPLATES_KEY,
  templateMatches,
} from "@/features/workflows";
import { useI18n } from "@/lib/i18n-context";
import { templateIdentity } from "@/lib/service-icons";
import { popularTemplates } from "../model/connector-view-model";
import { type ConnectorWizardStart, CreateConnectorDialog } from "./create-connector";
import { ServiceIcon } from "./service-icon";

const SEARCH_RESULTS = 12;
const SKELETON_CARDS = 8;

function ServiceCardsSkeleton() {
  return (
    <TemplateGrid wide>
      {Array.from({ length: SKELETON_CARDS }, (_, index) => (
        <div
          key={index}
          aria-hidden
          className="flex min-w-0 flex-row items-start gap-3 rounded-lg border bg-background p-4"
          data-slot="template-card-skeleton"
        >
          <Skeleton className="size-8 shrink-0 rounded-md" />
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="flex h-5 items-center">
              <Skeleton className={cn("h-3.5", index % 2 ? "w-20" : "w-28")} />
            </span>
            <span className="flex h-4 items-center">
              <Skeleton className="h-3 w-full" />
            </span>
            <span className="flex h-4 items-center">
              <Skeleton className="h-3 w-2/3" />
            </span>
          </span>
        </div>
      ))}
    </TemplateGrid>
  );
}

export function ConnectorOnboarding({ canChat }: { canChat: boolean }) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [start, setStart] = useState<{ key: number; from: ConnectorWizardStart } | null>(null);
  const templates = useQuery({ queryKey: TEMPLATES_KEY, queryFn: fetchTemplates });
  const sorted = useMemo(() => sortedTemplates(templates.data?.items ?? []), [templates.data]);
  const needle = query.trim();
  const shown = needle
    ? sorted.filter((template) => templateMatches(template, needle)).slice(0, SEARCH_RESULTS)
    : popularTemplates(sorted);
  const open = (from: ConnectorWizardStart) =>
    setStart((current) => ({ key: (current?.key ?? 0) + 1, from }));
  return (
    <OnboardingFrame lead={t("connectorOnboarding.lead")} testId="connector-onboarding">
      <div className="relative flex w-full items-center sm:w-[36rem]">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-3 size-4 text-muted-foreground"
        />
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("connectorOnboarding.search")}
          aria-label={t("connectorOnboarding.search")}
          className="h-10 pl-9"
          data-testid="connector-onboarding-search"
        />
      </div>
      <section className="flex flex-col gap-2" data-testid="connector-onboarding-services">
        <SectionHeading>
          {t(needle ? "connectorOnboarding.matches" : "connectorOnboarding.popular")}
        </SectionHeading>
        {templates.isError ? (
          <DataState
            state="error"
            line={t("create.template.loadFailed")}
            onRetry={() => void templates.refetch()}
          />
        ) : templates.isPending ? (
          <DataState
            state="loading"
            line={t("platform.inProgress")}
            skeleton={<ServiceCardsSkeleton />}
            testId="connector-onboarding-loading"
          />
        ) : shown.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t("connectorOnboarding.noMatch", { search: needle })}
          </p>
        ) : (
          <TemplateGrid wide>
            {shown.map((template) => (
              <TemplateCard
                key={template.slug}
                title={template.name}
                line={template.description}
                lead={
                  <ServiceIcon
                    service={templateIdentity(template.slug, template.base_url)}
                    tile="md"
                  />
                }
                onSelect={() => open({ way: "template", template: template.slug })}
                testId={`connector-onboarding-${template.slug}`}
              />
            ))}
          </TemplateGrid>
        )}
      </section>
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed px-4 py-3 text-sm">
        <span className="flex-1 text-muted-foreground">{t("connectorOnboarding.own")}</span>
        <Button
          variant="outline"
          size="sm"
          onClick={() => open({ way: "manual" })}
          data-testid="connector-onboarding-own"
        >
          {t("connectorOnboarding.ownAction")}
        </Button>
      </div>
      {start ? (
        <CreateConnectorDialog
          key={start.key}
          open
          onOpenChange={(next) => !next && setStart(null)}
          canChat={canChat}
          start={start.from}
        />
      ) : null}
    </OnboardingFrame>
  );
}
