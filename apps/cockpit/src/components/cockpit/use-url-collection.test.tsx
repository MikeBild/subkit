import { expect, test } from "bun:test";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import type { CollectionModel } from "@ui/hooks/use-collection";
import type { CollectionConfig } from "@ui/lib/collection";
import { renderToStaticMarkup } from "react-dom/server";
import { inboxSearchText } from "@/lib/i18n/inbox-search-test-fixtures";
import { useUrlCollection } from "./use-url-collection";

const config: CollectionConfig<string> = {
  id: (item) => item,
  text: (item) => item,
  filters: [],
  groupings: [],
};

for (const basepath of ["/cockpit/i/test-installation", "/cockpit"]) {
  test(`bug #1328: collection query edits preserve ${basepath}`, async () => {
    let model: CollectionModel<string> | undefined;
    function Collection() {
      model = useUrlCollection([], config);
      return null;
    }
    const root = createRootRoute();
    const history = createMemoryHistory({ initialEntries: [`${basepath}/intake`] });
    const router = createRouter({
      basepath,
      history,
      routeTree: root.addChildren([
        createRoute({ getParentRoute: () => root, path: "/intake", component: Collection }),
      ]),
    });
    await router.load();
    renderToStaticMarkup(<RouterProvider router={router} />);
    expect(model).toBeDefined();
    for (const query of [
      "Z",
      inboxSearchText.query.slice(0, 2),
      inboxSearchText.query,
      "Québec",
      "Tromsø",
      "",
    ]) {
      model?.setQuery(query);
      expect(history.location.pathname).toBe(`${basepath}/intake`);
      expect(new URLSearchParams(history.location.search).get("q") ?? "").toBe(query);
      await router.load();
      renderToStaticMarkup(<RouterProvider router={router} />);
    }
    expect(history.location.search).toBe("");
    expect(history.length).toBe(1);
  });
}
