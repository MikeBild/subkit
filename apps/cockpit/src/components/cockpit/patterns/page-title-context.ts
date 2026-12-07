import { createContext, useContext, useEffect } from "react";

export interface PageTitleValue {
  report(title: string | null): void;
}

export const PageTitleContext = createContext<PageTitleValue | null>(null);

export function useReportPageTitle(title: string): void {
  const report = useContext(PageTitleContext)?.report;
  useEffect(() => {
    if (!report || !title) return;
    report(title);
    return () => report(null);
  }, [report, title]);
}
