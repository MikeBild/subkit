import { expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { act } from "react";

const CHILD_FLAG = "SUBKIT_RUN_RULES_DOM_CHILD";
const TARGETS = [
  "https://crm.example/contacts",
  "https://mail.example/send",
  "https://chat.example/post",
  "https://sheet.example/rows",
  "https://log.example/entries",
];

test("edge: many targets: '+n more' keeps keyboard focus and toggles the full list with a real aria-expanded", async () => {
  if (process.env[CHILD_FLAG] !== "1") {
    const child = Bun.spawnSync([process.execPath, "test", import.meta.path], {
      env: { ...process.env, [CHILD_FLAG]: "1" },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(child.exitCode, new TextDecoder().decode(child.stderr)).toBe(0);
    return;
  }
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: "http://localhost",
  });
  for (const [name, value] of Object.entries({
    window: dom.window,
    document: dom.window.document,
    navigator: dom.window.navigator,
    HTMLElement: dom.window.HTMLElement,
    Node: dom.window.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  }))
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  dom.window.matchMedia = (media: string) =>
    ({
      matches: false,
      media,
      onchange: null,
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
      addEventListener() {},
      removeEventListener() {},
    }) as MediaQueryList;
  const { createRoot } = await import("react-dom/client");
  const { I18nContext } = await import("@/lib/i18n-context");
  const { i18nValue } = await import("@/components/cockpit/patterns/test-utils");
  const { EffectList } = await import("./rules-table");
  const document = dom.window.document;
  const root = createRoot(document.getElementById("root") as HTMLElement);
  const effect = () => document.querySelector<HTMLElement>('[data-testid="approval-run-effect"]');
  const more = () => document.querySelector<HTMLButtonElement>('[data-testid="approval-run-more"]');
  try {
    await act(async () => {
      root.render(
        <I18nContext.Provider value={i18nValue("en")}>
          <EffectList
            label="Targets"
            items={TARGETS}
            name="Run · Fan out · version 1"
            collapsible
          />
        </I18nContext.Provider>,
      );
    });
    expect(effect()?.textContent).not.toContain("https://sheet.example/rows");
    expect(more()?.textContent).toBe("+2 more");
    expect(more()?.getAttribute("aria-expanded")).toBe("false");
    const controls = more()?.getAttribute("aria-controls");
    expect(controls).toBeTruthy();
    expect(document.getElementById(String(controls))?.textContent).toContain(TARGETS[0]);

    // Tabbing onto the control must leave it in place and focused.
    await act(async () => {
      more()?.focus();
    });
    expect(more()).not.toBeNull();
    expect(document.activeElement).toBe(more());
    expect(document.activeElement?.tagName).toBe("BUTTON");

    // Enter / click opens the full list; focus stays on the same control.
    await act(async () => {
      more()?.click();
    });
    expect(effect()?.textContent).toContain("https://log.example/entries");
    expect(more()).not.toBeNull();
    expect(document.activeElement).toBe(more());
    expect(more()?.getAttribute("aria-expanded")).toBe("true");
    expect(more()?.textContent).toBe("Show fewer");
    expect(more()?.getAttribute("aria-label")).toBe(
      "Show fewer targets of Run · Fan out · version 1",
    );

    // A second activation collapses the list again.
    await act(async () => {
      more()?.click();
    });
    expect(effect()?.textContent).not.toContain("https://sheet.example/rows");
    expect(more()?.getAttribute("aria-expanded")).toBe("false");
    expect(more()?.textContent).toBe("+2 more");
    expect(document.activeElement).toBe(more());
  } finally {
    await act(async () => root.unmount());
  }
});

test("edge: three or fewer targets show no toggle", async () => {
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { I18nContext } = await import("@/lib/i18n-context");
  const { i18nValue } = await import("@/components/cockpit/patterns/test-utils");
  const { EffectList } = await import("./rules-table");
  const html = renderToStaticMarkup(
    <I18nContext.Provider value={i18nValue("en")}>
      <EffectList label="Targets" items={TARGETS.slice(0, 3)} name="Run · X" collapsible />
    </I18nContext.Provider>,
  );
  expect(html).not.toContain("approval-run-more");
});
