import { Skeleton } from "@ui/atoms/skeleton";
import type { ComponentProps, ReactNode } from "react";
import type { ActionSpec } from "./action-button";
import { ActionFailureHost } from "./action-failure";
import { Page } from "./page";
import { PageHeader } from "./page-header";
import { type PageTab, PageTabs } from "./page-tabs";
import { StatusStrip } from "./status-strip";
import { TechnicalDetails } from "./tab-body";

export type DetailStrip = ComponentProps<typeof StatusStrip>;

export function DetailPage({
  testId,
  back,
  title,
  badge,
  purpose,
  action,
  menu,
  strip,
  status,
  notice,
  tabs,
  defaultTab,
  loading,
  loadingPurpose,
  technical,
  purposeLines = 2,
  children,
}: {
  testId: string;
  back: { to: string; label: string };
  title: string;
  badge?: ReactNode;
  purpose?: ReactNode;
  action?: ReactNode | ActionSpec;
  menu?: ReactNode;
  strip?: DetailStrip | null;
  status?: ReactNode;
  notice?: ReactNode;
  tabs?: readonly PageTab[];
  defaultTab?: string;
  loading?: boolean;
  loadingPurpose?: boolean;
  technical?: ReactNode;
  purposeLines?: 1 | 2;
  children?: ReactNode;
}) {
  return (
    <Page
      kind="detail"
      surface="detail"
      scroll="page"
      failureHost={false}
      testId={testId}
      header={
        <PageHeader
          back={back}
          title={title}
          badge={badge}
          purpose={purpose}
          action={action}
          menu={menu}
          loading={loading}
          loadingPurpose={loadingPurpose}
          purposeLines={purposeLines}
          testId={`${testId}-header`}
        />
      }
    >
      <div className="@container flex flex-col gap-4" data-slot="detail-body">
        {strip ? <StatusStrip testId={`${testId}-strip`} {...strip} /> : status}
        {notice}
        <ActionFailureHost level="page" />
        {tabs && tabs.length > 0 ? (
          <PageTabs tabs={tabs} param="tab" testId={`${testId}-tabs`} defaultValue={defaultTab} />
        ) : null}
        {children}
        {technical ? (
          <TechnicalDetails testId={`${testId}-technical`}>{technical}</TechnicalDetails>
        ) : null}
      </div>
    </Page>
  );
}

export function DetailPageLoading({
  testId,
  back,
  title = "",
  purpose,
  purposeLines = 2,
  strip = true,
  badge = true,
  actions = true,
  tabs = false,
  children,
}: {
  testId: string;
  back: { to: string; label: string };
  title?: string;
  purpose?: boolean;
  purposeLines?: 1 | 2;
  strip?: boolean;
  badge?: boolean;
  actions?: boolean;
  tabs?: boolean;
  children?: ReactNode;
}) {
  return (
    <Page
      kind="detail"
      surface="detail"
      scroll="page"
      failureHost={false}
      testId={testId}
      header={
        <PageHeader
          back={back}
          title={title}
          loading
          loadingPurpose={purpose}
          loadingSlots={{ badge, actions }}
          purposeLines={purposeLines}
          testId={`${testId}-header`}
        />
      }
    >
      <div className="@container flex flex-col gap-4" data-slot="detail-body">
        {strip ? <StatusStrip testId={`${testId}-strip`} tone="info" line="" loading /> : null}
        {tabs ? (
          <div className="pt-2" data-slot="detail-tabs-loading">
            <div className="inline-flex min-h-10 items-center gap-0.5 rounded-control bg-muted p-1">
              {["w-20", "w-24", "w-16", "w-20"].map((width, index) => (
                <Skeleton key={index} className={`h-8 ${width} rounded-sm`} />
              ))}
            </div>
          </div>
        ) : null}
        {children ?? (
          <>
            <Skeleton className="h-9 w-72 max-w-full" />
            <Skeleton className="h-64 w-full" />
          </>
        )}
      </div>
    </Page>
  );
}
