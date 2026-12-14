import { useRouter } from "@tanstack/react-router";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@ui/molecules/tabs";
import { type ReactNode, useCallback, useState, useSyncExternalStore } from "react";

export interface PageTab {
  value: string;
  label: string;
  count?: number;
  testId?: string;
  content: ReactNode;
}

export function tabFromSearch(
  search: string,
  param: string,
  values: readonly string[],
  fallback: string,
): string {
  const raw = new URLSearchParams(search).get(param);
  return raw !== null && values.includes(raw) ? raw : fallback;
}

const TAB_SHEET_PARAMS = ["step", "grant", "tool", "version"] as const;

export function searchWithTab(
  search: string,
  param: string,
  value: string,
  defaultValue: string,
): string {
  const params = new URLSearchParams(search);
  for (const sheet of TAB_SHEET_PARAMS) params.delete(sheet);
  if (value === defaultValue) params.delete(param);
  else params.set(param, value);
  const query = params.toString();
  return query ? `?${query}` : "";
}

export function PageTabs({
  tabs,
  param,
  testId,
  defaultValue,
}: {
  tabs: readonly PageTab[];
  param: "tab" | "section";
  testId: string;
  defaultValue?: string;
}) {
  const { history } = useRouter();
  const subscribe = useCallback((notify: () => void) => history.subscribe(notify), [history]);
  const readSearch = () => history.location.search;
  const search = useSyncExternalStore(subscribe, readSearch, readSearch);
  const values = tabs.map((tab) => tab.value);
  const fallback = defaultValue && values.includes(defaultValue) ? defaultValue : (values[0] ?? "");
  const active = tabFromSearch(search, param, values, fallback);
  const [visited, setVisited] = useState<ReadonlySet<string>>(() => new Set([active]));
  if (!visited.has(active)) setVisited(new Set([...visited, active]));

  const choose = (value: string) => {
    const { pathname, search: current, hash } = history.location;
    history.replace(`${pathname}${searchWithTab(current, param, value, fallback)}${hash}`);
  };

  return (
    <Tabs
      value={active}
      onValueChange={choose}
      data-slot="page-tabs"
      data-testid={testId}
      className="pt-2"
    >
      <TabsList data-testid={`${testId}-list`}>
        {tabs.map((tab) => (
          <TabsTrigger
            key={tab.value}
            value={tab.value}
            data-testid={tab.testId ?? `${testId}-tab-${tab.value}`}
          >
            {tab.label}
            {tab.count !== undefined ? (
              <span className="text-xs tabular-nums text-muted-foreground">{tab.count}</span>
            ) : null}
          </TabsTrigger>
        ))}
      </TabsList>
      {tabs.map((tab) =>
        visited.has(tab.value) ? (
          <TabsContent
            key={tab.value}
            value={tab.value}
            forceMount
            hidden={tab.value !== active}
            className="sk-fade-in mt-4 flex flex-col gap-8"
          >
            {tab.content}
          </TabsContent>
        ) : null,
      )}
    </Tabs>
  );
}
