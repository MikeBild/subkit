import { afterAll, beforeAll, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { act, type ReactElement, useState } from "react";
import type { Root } from "react-dom/client";

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: "http://localhost",
  pretendToBeVisual: true,
});
const saved = new Map<string, PropertyDescriptor | undefined>();
let root: Root | undefined;
const isChild = Boolean(process.env.SUBKIT_NOTE_EDITOR_DOM_CHILD);

beforeAll(() => {
  if (!isChild) return;
  const rects = () => ({
    length: 0,
    item: () => null,
    [Symbol.iterator]: function* () {},
  });
  dom.window.Range.prototype.getClientRects = rects as unknown as () => DOMRectList;
  dom.window.Range.prototype.getBoundingClientRect = () =>
    ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }) as DOMRect;
  dom.window.matchMedia = (media: string) =>
    ({
      matches: false,
      media,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
    }) as MediaQueryList;
  const globals: Record<string, unknown> = {
    window: dom.window,
    Window: dom.window.Window,
    document: dom.window.document,
    navigator: dom.window.navigator,
    HTMLElement: dom.window.HTMLElement,
    HTMLInputElement: dom.window.HTMLInputElement,
    HTMLTextAreaElement: dom.window.HTMLTextAreaElement,
    Element: dom.window.Element,
    Node: dom.window.Node,
    Text: dom.window.Text,
    NodeFilter: dom.window.NodeFilter,
    MutationObserver: dom.window.MutationObserver,
    CustomEvent: dom.window.CustomEvent,
    Event: dom.window.Event,
    KeyboardEvent: dom.window.KeyboardEvent,
    MouseEvent: dom.window.MouseEvent,
    PointerEvent: dom.window.MouseEvent,
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
    requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
    cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
    IS_REACT_ACT_ENVIRONMENT: true,
    ResizeObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  };
  for (const [name, value] of Object.entries(globals)) {
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
});

afterAll(async () => {
  if (!isChild) return;
  if (root) await act(async () => root?.unmount());
  dom.window.close();
  for (const [name, descriptor] of saved) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

const runInChild = (name: string) => {
  const child = Bun.spawnSync([process.execPath, "test", import.meta.path, "-t", name], {
    env: { ...process.env, SUBKIT_NOTE_EDITOR_DOM_CHILD: "1" },
    stdout: "pipe",
    stderr: "pipe",
  });
  expect(child.exitCode, new TextDecoder().decode(child.stderr)).toBe(0);
};

const doc = () => dom.window.document;
const query = (id: string) => doc().querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const settle = () =>
  act(async () => {
    for (let frame = 0; frame < 4; frame++)
      await new Promise<void>((resolve) => dom.window.requestAnimationFrame(() => resolve()));
  });
const click = (target: Element | null) =>
  act(async () => {
    if (!target) throw new Error("click target missing");
    target.dispatchEvent(new dom.window.MouseEvent("pointerdown", { bubbles: true, button: 0 }));
    target.dispatchEvent(new dom.window.MouseEvent("mousedown", { bubbles: true, button: 0 }));
    target.dispatchEvent(new dom.window.MouseEvent("pointerup", { bubbles: true, button: 0 }));
    target.dispatchEvent(new dom.window.MouseEvent("mouseup", { bubbles: true, button: 0 }));
    target.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, button: 0 }));
  });

async function mount(element: ReactElement) {
  const { createRoot } = await import("react-dom/client");
  const { UiProvider } = await import("@ui/lib/ui-context");
  const { TooltipProvider } = await import("@ui/molecules/tooltip");
  const { I18nContext } = await import("@/lib/i18n-context");
  const { i18nValue } = await import("@/components/cockpit/patterns/test-utils");
  const { Workflow } = await import("lucide-react");
  const { errorCatalog } = await import("@shared/error-catalog.ts");
  root = createRoot(doc().getElementById("root") as HTMLElement);
  await act(async () =>
    root?.render(
      <I18nContext.Provider value={i18nValue("en")}>
        <UiProvider lang="en" mark={Workflow} appName="SubKit" errors={errorCatalog("en")}>
          <TooltipProvider>{element}</TooltipProvider>
        </UiProvider>
      </I18nContext.Provider>,
    ),
  );
  await settle();
}

async function type(area: HTMLTextAreaElement, next: string) {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(
      dom.window.HTMLTextAreaElement.prototype,
      "value",
    )?.set;
    setter?.call(area, next);
    area.setSelectionRange(next.length, next.length);
    area.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
  await settle();
}

async function editor() {
  return (await import("@ui/organisms/markdown-editor")).MarkdownEditor;
}

test("type → preview updates: typed markdown renders live in the split view", async () => {
  if (!isChild) return runInChild("type → preview updates");
  const MarkdownEditor = await editor();
  let latest = "";
  function Harness() {
    const [value, setValue] = useState("");
    latest = value;
    return <MarkdownEditor id="body" value={value} onChange={setValue} testId="md" />;
  }
  await mount(<Harness />);
  expect(query("md")?.getAttribute("data-mode")).toBe("split");
  const area = doc().getElementById("body") as HTMLTextAreaElement;
  await type(area, "## Rule");
  expect(latest).toBe("## Rule");
  expect(query("md-rendered")?.querySelector("h1,h2,h3,h4")?.textContent).toBe("Rule");
  await type(area, "## Rule\n\n- **one** two");
  const rendered = query("md-rendered");
  expect(rendered?.querySelector("strong")?.textContent).toBe("one");
  expect(rendered?.textContent).not.toContain("**");
  expect(query("md")?.textContent).toContain("3 words");
});

test("the editor offers Edit, Split and Preview with a format toolbar", async () => {
  if (!isChild) return runInChild("the editor offers Edit");
  const MarkdownEditor = await editor();
  await mount(<MarkdownEditor id="body" value="## Rule" onChange={() => {}} testId="md" />);
  const modes = Array.from(doc().querySelectorAll("button[aria-pressed]")).map(
    (button) => button.textContent,
  );
  expect(modes).toEqual(["Edit", "Split", "Preview"]);
  expect(doc().querySelector('[role="toolbar"]')).not.toBeNull();
  await click(query("md-preview"));
  await settle();
  expect(query("md")?.getAttribute("data-mode")).toBe("preview");
  expect(doc().getElementById("body")).toBeNull();
});

test("a parent reset replaces the editor text", async () => {
  if (!isChild) return runInChild("a parent reset");
  const MarkdownEditor = await editor();
  let reset: () => void = () => {};
  function Harness() {
    const [value, setValue] = useState("draft");
    reset = () => setValue("# Saved");
    return <MarkdownEditor id="body" value={value} onChange={setValue} testId="md" />;
  }
  await mount(<Harness />);
  await act(async () => reset());
  await settle();
  expect((doc().getElementById("body") as HTMLTextAreaElement).value).toBe("# Saved");
});

test("the bold tool wraps the selection and reports it", async () => {
  if (!isChild) return runInChild("the bold tool");
  const MarkdownEditor = await editor();
  let latest = "";
  function Harness() {
    const [value, setValue] = useState("word");
    latest = value;
    return <MarkdownEditor id="body" value={value} onChange={setValue} testId="md" />;
  }
  await mount(<Harness />);
  const area = doc().getElementById("body") as HTMLTextAreaElement;
  area.focus();
  area.setSelectionRange(0, 4);
  await click(query("md-bold"));
  await settle();
  expect(latest).toBe("**word**");
});

test("typing @ and picking a reference inserts a single @ token", async () => {
  if (!isChild) return runInChild("typing @");
  const MarkdownEditor = await editor();
  const { BookOpen } = await import("lucide-react");
  let latest = "";
  function Harness() {
    const [value, setValue] = useState("See ");
    latest = value;
    return (
      <MarkdownEditor
        id="body"
        value={value}
        onChange={setValue}
        refs={{
          groups: [{ prefix: "skill", label: "Skills", icon: BookOpen, names: ["tone"] }],
          search: "Search",
          hint: "Type @",
        }}
      />
    );
  }
  await mount(<Harness />);
  const area = doc().getElementById("body") as HTMLTextAreaElement;
  area.focus();
  area.setSelectionRange(4, 4);
  await act(async () => {
    area.dispatchEvent(
      new dom.window.KeyboardEvent("keydown", { key: "@", bubbles: true, cancelable: true }),
    );
  });
  await type(area, "See @");
  const option = Array.from(doc().querySelectorAll("button")).find(
    (button) => button.textContent?.includes("tone") && button.textContent.includes("@skill"),
  );
  expect(option).toBeDefined();
  await click(option ?? null);
  await settle();
  expect(latest).toBe("See @skill:tone");
});

test("an outside label targets the editor text area", async () => {
  if (!isChild) return runInChild("an outside label");
  const MarkdownEditor = await editor();
  await mount(
    <>
      <label htmlFor="purpose" data-testid="label">
        Purpose
      </label>
      <MarkdownEditor id="purpose" label="Purpose" value="" onChange={() => {}} testId="md" />
    </>,
  );
  const label = query("label") as HTMLLabelElement;
  expect(label.control).toBe(doc().getElementById("purpose"));
});
