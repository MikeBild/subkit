import { describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { act, type ComponentProps } from "react";
import type { Root } from "react-dom/client";
import type { Bootstrap } from "@/api/client";
import { SessionContext } from "@/app/session-context";
import { AiProviderSetup } from "@/features/ai-access/ai-provider-setup";
import { render } from "../model/settings-fixtures";
import type { PersonalDrafts } from "../model/settings-personal";

let access: Bootstrap["ai_access"] = {
  configured: true,
  provider: "anthropic",
  model: "claude-haiku-4-5",
  own_key: true,
};

const DOM_CHILD = "SUBKIT_WORKSPACE_AI_DOM_CHILD";
const { WorkspaceAiArea: Area } = await import("./settings-workspace-ai");

function WorkspaceAiArea(props: ComponentProps<typeof Area>) {
  return (
    <SessionContext.Provider value={{ ai_access: access } as unknown as Bootstrap}>
      <Area {...props} />
    </SessionContext.Provider>
  );
}

function isolated(name: string, body: () => Promise<void>) {
  test(name, async () => {
    if (process.env[DOM_CHILD] !== "1") {
      const child = Bun.spawnSync([process.execPath, "test", import.meta.path, "-t", name], {
        env: { ...process.env, [DOM_CHILD]: "1" },
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(child.exitCode, new TextDecoder().decode(child.stderr)).toBe(0);
      return;
    }
    await body();
  });
}

function install(dom: JSDOM) {
  dom.window.matchMedia = ((media: string) =>
    ({
      matches: false,
      media,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
    }) as MediaQueryList) as typeof dom.window.matchMedia;
  const globals: Record<string, unknown> = {
    window: dom.window,
    document: dom.window.document,
    navigator: dom.window.navigator,
    HTMLElement: dom.window.HTMLElement,
    HTMLInputElement: dom.window.HTMLInputElement,
    Node: dom.window.Node,
    MutationObserver: dom.window.MutationObserver,
    CustomEvent: dom.window.CustomEvent,
    Event: dom.window.Event,
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
    requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
    cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals))
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}

function area(drafts: Record<string, string | undefined> = {}, keyInvalid = false) {
  return render(
    <WorkspaceAiArea
      drafts={drafts}
      keyInvalid={keyInvalid}
      disabled={false}
      onChange={() => {}}
    />,
  );
}

describe("KI-Zugang im Self-Service", () => {
  test("shows the stored workspace access when the page opens", () => {
    access = {
      configured: true,
      provider: "anthropic",
      model: "claude-haiku-4-5",
      own_key: true,
    };
    const html = area();
    expect(html).toContain('data-testid="settings-workspace-ai-current"');
    expect(html).toContain("Anthropic · claude-haiku-4-5");
    expect(html).toContain(">Ändern<");
    expect(html).not.toContain(">Weiter<");
  });

  test("shows the active named connection instead of a second access form", () => {
    access = { configured: false, provider: null, model: null, own_key: false };
    const html = render(
      <WorkspaceAiArea
        drafts={{}}
        keyInvalid={false}
        disabled={false}
        onChange={() => {}}
        namedConnection={{ name: "Company gateway", model: "chat-example" }}
      />,
    );
    expect(html).toContain("Company gateway · chat-example");
    expect(html).toContain('data-testid="settings-workspace-ai-current"');
    expect(html).not.toContain('data-testid="ai-provider-search"');
  });

  test("offers the common picker only when an access is not configured", () => {
    access = { configured: false, provider: null, model: null, own_key: false };
    const html = area();
    expect(html).toContain(">KI-Zugang wählen<");
    for (const provider of ["anthropic", "openai", "gemini"])
      expect(html).toContain(`data-provider-id="${provider}"`);
    expect(html).not.toContain(">Weitere Anbieter<");
    expect(html).not.toContain('data-testid="settings-workspace-ai-current"');
  });

  test("keeps an existing key optional while editing the stored provider and pre-fills its model", () => {
    const html = render(
      <AiProviderSetup
        allowedPresetIds={["anthropic"]}
        modelRequired={false}
        initial={{ presetId: "anthropic", model: "claude-haiku-4-5", hasSavedKey: true }}
        onSubmit={async () => {}}
      />,
    );
    expect(html).toContain('value="claude-haiku-4-5"');
    const key = html.match(/<input[^>]*name="apiKey"[^>]*>/)?.[0] ?? "";
    expect(key).not.toContain("required");
    expect(html).toContain(">Auswahl übernehmen<");
  });

  test("uses the provider default without showing a redundant model field", () => {
    const html = render(
      <AiProviderSetup
        allowedPresetIds={["anthropic"]}
        modelRequired={false}
        initial={{ presetId: "anthropic" }}
        onSubmit={async () => {}}
      />,
    );
    expect(html).not.toContain('data-testid="ai-provider-model"');
    expect(html).toContain('<input type="hidden" readOnly="" name="model" value=""');
  });

  test("reopens editing after an incomplete replacement so the user can retry", () => {
    access = { configured: false, provider: null, model: null, own_key: false };
    const html = area({}, true);
    expect(html).toContain(">KI-Zugang wählen<");
    expect(html).not.toContain('data-testid="settings-workspace-ai-current"');
  });

  isolated(
    "editing the stored provider keeps its key and emits one draft for the existing save action",
    async () => {
      access = {
        configured: true,
        provider: "anthropic",
        model: "claude-haiku-4-5",
        own_key: true,
      };
      const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true });
      install(dom);
      const { createRoot } = await import("react-dom/client");
      const { TooltipProvider } = await import("@ui/molecules/tooltip");
      const { I18nContext } = await import("@/lib/i18n-context");
      const { i18nValue } = await import("@/components/cockpit/patterns/test-utils");
      const capture: { change?: PersonalDrafts } = {};
      let root: Root | undefined;
      try {
        root = createRoot(dom.window.document.getElementById("root") as HTMLElement);
        await act(async () => {
          root?.render(
            <I18nContext.Provider value={i18nValue()}>
              <TooltipProvider>
                <WorkspaceAiArea
                  drafts={{}}
                  keyInvalid={false}
                  disabled={false}
                  onChange={(next) => {
                    capture.change = next;
                  }}
                />
              </TooltipProvider>
            </I18nContext.Provider>,
          );
        });
        const edit = [...dom.window.document.querySelectorAll("button")].find(
          (item) => item.textContent === "Ändern",
        );
        await act(async () =>
          edit?.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true })),
        );
        const model = dom.window.document.querySelector<HTMLInputElement>('input[name="model"]');
        expect(model?.value).toBe("claude-haiku-4-5");
        const key = dom.window.document.querySelector<HTMLInputElement>('input[name="apiKey"]');
        expect(key?.required).toBe(false);
        const form = dom.window.document.querySelector("form");
        await act(async () =>
          form?.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true })),
        );
        if (!capture.change) throw new Error("The picker did not emit a settings draft");
        expect(capture.change).toEqual({
          aiProvider: "anthropic",
          aiModel: "claude-haiku-4-5",
          aiKey: undefined,
        });
        expect(dom.window.document.querySelectorAll('button[type="submit"]').length).toBe(0);
      } finally {
        if (root) await act(async () => root?.unmount());
        dom.window.close();
      }
    },
  );
});
