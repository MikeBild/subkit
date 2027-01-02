import { expect, jest } from "bun:test";
import { isolatedDom, renderHook, setupDom } from "./dom-harness";

const isolated = isolatedDom(import.meta.path);

isolated("useCollection derives groups and reports every state change", async () => {
  const dom = await setupDom();
  const { act } = await import("react");
  const { useCollection } = await import("@ui/hooks/use-collection");
  const items = [
    { id: "a", title: "Alpha", cat: "X" },
    { id: "b", title: "Beta", cat: "Y" },
  ];
  const config = {
    id: (item: (typeof items)[number]) => item.id,
    text: (item: (typeof items)[number]) => item.title,
    filters: [{ id: "all", label: "Alle", test: () => true }],
    groupings: [{ id: "cat", label: "Kategorie", key: (item: (typeof items)[number]) => item.cat }],
  };
  const changes: string[] = [];
  const hook = await renderHook(dom, () =>
    useCollection(items, config, { onStateChange: (state) => changes.push(state.q) }),
  );
  expect(hook.current().result.groups.map((group) => group.label)).toEqual(["X", "Y"]);
  await act(async () => hook.current().setQuery("bet"));
  expect(hook.current().result.shown.map((item) => item.id)).toEqual(["b"]);
  await act(async () => hook.current().selectAll());
  expect(hook.current().isSelected(items[1] ?? items[0]!)).toBe(true);
  expect(changes).toEqual(["bet", "bet"]);
  await dom.unmount();
});

isolated("useCollectionUrl restores the state from the URL and writes changes back", async () => {
  const dom = await setupDom();
  const { act } = await import("react");
  const { useCollection } = await import("@ui/hooks/use-collection");
  const { useCollectionUrl } = await import("@ui/hooks/use-collection-url");
  const items = [
    { id: "a", title: "Alpha", on: true },
    { id: "b", title: "Beta", on: false },
  ];
  const config = {
    id: (item: (typeof items)[number]) => item.id,
    text: (item: (typeof items)[number]) => item.title,
    filters: [
      { id: "all", label: "Alle", test: () => true },
      { id: "off", label: "Aus", test: (item: (typeof items)[number]) => !item.on },
    ],
    groupings: [{ id: "none", label: "Keine", key: null }],
  };
  const writes: string[] = [];
  const hook = await renderHook(dom, () => {
    const url = useCollectionUrl(config, "?filter=off&view=rows", (next) => writes.push(next));
    return useCollection(items, config, url);
  });
  expect(hook.current().state.filter).toBe("off");
  expect(hook.current().state.view).toBe("rows");
  expect(hook.current().result.shown.map((item) => item.id)).toEqual(["b"]);
  await act(async () => hook.current().setFilter("all"));
  expect(writes).toEqual(["?view=rows"]);
  await dom.unmount();
});

isolated("useCollectionUrl keeps a filter that only exists once the items arrived", async () => {
  const dom = await setupDom();
  const { act, useMemo, useState } = await import("react");
  const { useCollection } = await import("@ui/hooks/use-collection");
  const { useCollectionUrl } = await import("@ui/hooks/use-collection-url");
  interface Item {
    id: string;
    cat: string;
  }
  let arrive: (items: Item[]) => void = () => {};
  const writes: string[] = [];
  const hook = await renderHook(dom, () => {
    const [items, setItems] = useState<Item[]>([]);
    arrive = setItems;
    const config = useMemo(
      () => ({
        id: (item: Item) => item.id,
        text: (item: Item) => item.id,
        filters: [
          { id: "all", label: "Alle", test: () => true },
          ...[...new Set(items.map((item) => item.cat))].map((cat) => ({
            id: `category-${cat}`,
            label: cat,
            test: (item: Item) => item.cat === cat,
          })),
        ],
        groupings: [{ id: "none", label: "Keine", key: null }],
      }),
      [items],
    );
    const url = useCollectionUrl(config, "?filter=category-dispatch", (next) => writes.push(next));
    return useCollection(items, config, url);
  });
  expect(hook.current().result.filter).toBe("all");
  await act(async () =>
    arrive([
      { id: "a", cat: "dispatch" },
      { id: "b", cat: "finance" },
    ]),
  );
  expect(hook.current().result.shown.map((item) => item.id)).toEqual(["a"]);
  expect(hook.current().result.filter).toBe("category-dispatch");
  await act(async () => hook.current().setView("rows"));
  expect(writes).toEqual(["?filter=category-dispatch&view=rows"]);
  await dom.unmount();
});

isolated("useDebouncedValue settles after the delay", async () => {
  const dom = await setupDom();
  const { act, useState } = await import("react");
  const { useDebouncedValue } = await import("@ui/hooks/use-debounced-value");
  let set: (value: string) => void = () => {};
  const hook = await renderHook(dom, () => {
    const [value, setValue] = useState("a");
    set = setValue;
    return useDebouncedValue(value, 20);
  });
  jest.useFakeTimers();
  try {
    await act(async () => set("ab"));
    expect(hook.current()).toBe("a");
    await act(async () => {
      jest.advanceTimersByTime(40);
    });
    expect(hook.current()).toBe("ab");
  } finally {
    jest.useRealTimers();
  }
  await dom.unmount();
});

isolated("useDisclosure opens, closes and toggles", async () => {
  const dom = await setupDom();
  const { act } = await import("react");
  const { useDisclosure } = await import("@ui/hooks/use-disclosure");
  const hook = await renderHook(dom, () => useDisclosure());
  await act(async () => hook.current().onOpen());
  expect(hook.current().open).toBe(true);
  await act(async () => hook.current().onToggle());
  expect(hook.current().open).toBe(false);
  await dom.unmount();
});

isolated("usePopover closes on Esc and returns focus, closes on an outside click", async () => {
  const dom = await setupDom();
  const { act } = await import("react");
  const { usePopover } = await import("@ui/hooks/use-popover");
  let api: ReturnType<typeof usePopover> | undefined;
  function Harness() {
    const popover = usePopover();
    api = popover;
    return (
      <div>
        <button type="button" ref={popover.triggerRef} {...popover.triggerProps}>
          open
        </button>
        {popover.open ? (
          <div ref={popover.contentRef}>
            <button type="button">inside</button>
          </div>
        ) : null}
        <p id="outside">outside</p>
      </div>
    );
  }
  await dom.render(<Harness />);
  const trigger = dom.document.querySelector("button");
  await act(async () => trigger?.click());
  expect(api?.open).toBe(true);
  expect(trigger?.getAttribute("aria-expanded")).toBe("true");
  await dom.key("Escape");
  expect(api?.open).toBe(false);
  expect(dom.document.activeElement).toBe(trigger);
  await act(async () => trigger?.click());
  const inside = [...dom.document.querySelectorAll("button")].at(1);
  await act(async () => {
    inside?.dispatchEvent(new dom.window.Event("pointerdown", { bubbles: true }));
  });
  expect(api?.open).toBe(true);
  await act(async () => {
    dom.document
      .getElementById("outside")
      ?.dispatchEvent(new dom.window.Event("pointerdown", { bubbles: true }));
  });
  expect(api?.open).toBe(false);
  await dom.unmount();
});

isolated("useHotkeys fires mod+k everywhere and / only outside fields", async () => {
  const dom = await setupDom();
  const { useHotkeys } = await import("@ui/hooks/use-hotkeys");
  const fired: string[] = [];
  function Harness() {
    useHotkeys(
      { "mod+k": () => fired.push("palette"), "/": () => fired.push("search") },
      { allowInInput: ["mod+k"] },
    );
    return <input aria-label="field" />;
  }
  await dom.render(<Harness />);
  const input = dom.document.querySelector("input") ?? undefined;
  await dom.key("k", { metaKey: true });
  await dom.key("/");
  await dom.key("/", {}, input);
  await dom.key("k", { ctrlKey: true }, input);
  await dom.key("k");
  expect(fired).toEqual(["palette", "search", "palette"]);
  await dom.unmount();
});
