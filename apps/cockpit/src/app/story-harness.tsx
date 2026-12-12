import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import type { ReactElement } from "react";
import { type Locale, translate, translatePlural } from "@/lib/i18n";
import { I18nContext, type I18nValue } from "@/lib/i18n-context";

export type StorySeed = readonly (readonly [readonly unknown[], unknown])[];

function i18n(locale: Locale): I18nValue {
  return {
    locale,
    preference: locale,
    setPreference: () => undefined,
    t: (key, values) => translate(locale, key, values),
    tn: (key, count, values) => translatePlural(locale, key, count, values),
    dateTime: (value) => String(value),
  };
}

export function StoryHarness({
  locale,
  seed,
  prefixSeed = [],
  children,
}: {
  locale: Locale;
  seed: StorySeed;
  prefixSeed?: StorySeed;
  children: () => ReactElement;
}) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Number.POSITIVE_INFINITY, enabled: false },
    },
  });
  for (const [key, data] of seed) client.setQueryData(key, data);
  for (const [key, data] of prefixSeed) client.setQueryDefaults(key, { initialData: data });
  const router = createRouter({
    routeTree: createRootRoute({ component: children }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  return (
    <I18nContext.Provider value={i18n(locale)}>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </I18nContext.Provider>
  );
}
