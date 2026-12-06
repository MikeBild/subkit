import { PAGE_GUTTER } from "@ui/lib/page-frame";
import { cn } from "@ui/lib/utils";
import type { ReactNode } from "react";
import { Page, type PageKind, pageColumn } from "./page";

export function Screen({
  testId,
  children,
}: {
  testId: string;
  kind?: PageKind;
  children: ReactNode;
}) {
  return (
    <Page kind="workspace" scroll="page" testId={testId} header={null}>
      <div className={cn(PAGE_GUTTER, "pt-6 has-[[data-slot=page-header]]:pt-0", pageColumn())}>
        {children}
      </div>
    </Page>
  );
}
