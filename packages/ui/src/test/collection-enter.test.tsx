import { expect } from "bun:test";
import { isolatedDom, setupDom } from "./dom-harness";

const isolated = isolatedDom(import.meta.path);

async function open() {
  const dom = await setupDom();
  const { act } = await import("react");
  const { useCollection } = await import("@ui/hooks/use-collection");
  const { Collection } = await import("@ui/organisms/collection");
  const opened: string[] = [];
  const config = {
    id: (item: string) => item,
    text: (item: string) => item,
    filters: [{ id: "all", label: "Alle", test: () => true }],
    groupings: [{ id: "none", label: "Keine", key: null }],
  };
  const items = ["first", "second"];
  function Fixture() {
    const model = useCollection(items, config, { defaultState: { view: "rows" } });
    return (
      <Collection
        model={model}
        keyboard
        entry={(item) => ({
          title: item,
          onOpen: () => opened.push(item),
          action: { label: `Act on ${item}`, onAction: () => {} },
        })}
      />
    );
  }
  await dom.render(<Fixture />);
  const press = async (target: Element, key: string) => {
    const event = new window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    await act(async () => {
      target.dispatchEvent(event);
    });
    return event.defaultPrevented;
  };
  const action = [...document.querySelectorAll("button")].find(
    (button) => button.textContent === "Act on second",
  );
  if (!action) throw new Error("the action button is missing");
  return { dom, press, opened, action };
}

isolated("Enter stays with a focused button, with and without an active row", async () => {
  const { dom, press, opened, action } = await open();
  expect(await press(action, "Enter")).toBe(false);
  await press(document.body, "j");
  expect(await press(action, "Enter")).toBe(false);
  expect(opened).toEqual([]);
  await dom.unmount();
});

isolated("Enter opens the active row and does nothing without one", async () => {
  const { dom, press, opened } = await open();
  expect(await press(document.body, "Enter")).toBe(false);
  expect(opened).toEqual([]);
  await press(document.body, "j");
  expect(await press(document.body, "Enter")).toBe(true);
  expect(opened).toEqual(["first"]);
  await dom.unmount();
});
