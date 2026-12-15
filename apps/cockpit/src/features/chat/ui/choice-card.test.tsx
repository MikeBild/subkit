import { expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { act, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { render } from "@/components/cockpit/patterns/test-utils";
import { translate } from "@/lib/i18n";
import type { ChatChoice, ChoiceAnswer } from "../model/choice";
import type { DecisionFailure } from "../model/decision-failure";
import { ChatChoiceCard } from "./choice-card";

const CHILD_FLAG = "SUBKIT_CHAT_CHOICE_DOM_CHILD";

const single: ChatChoice = {
  id: "choice-1",
  toolCallId: "call-1",
  question: "Which calendar should I use?",
  options: [
    { value: "work", label: "Work", description: "Shared with the team" },
    { value: "home", label: "Home" },
    { value: "none", label: "None" },
  ],
  expiresAt: "2099-01-01T00:00:00Z",
  multiple: false,
  min: 1,
  max: 1,
};

const many: ChatChoice = { ...single, id: "choice-2", multiple: true, min: 1, max: 3 };

const noop = () => {};

function card(
  choice: ChatChoice,
  props: { busy?: boolean; locked?: boolean; error?: DecisionFailure | false } = {},
): ReactNode {
  return (
    <ChatChoiceCard
      choice={choice}
      busy={props.busy ?? false}
      locked={props.locked}
      error={props.error ?? false}
      onAnswer={noop}
      testId="c"
    />
  );
}

const tag = (html: string, id: string) =>
  html.match(new RegExp(`<[a-z]+[^>]*data-testid="${id}"[^>]*>`))?.[0] ?? "";
const isDisabled = (element: string) => /\sdisabled(=|>|\s|$)/.test(element);

test("a single choice has no send button: each option is a button that sends", () => {
  const html = render(card(single), "en");
  expect(html).not.toContain('data-testid="c-submit"');
  for (const value of ["work", "home", "none"]) {
    const option = tag(html, `c-option-${value}`);
    expect(option).toStartWith("<button");
    expect(option).toContain('type="button"');
    expect(isDisabled(option)).toBe(false);
  }
  expect(tag(html, "c-select")).toStartWith("<fieldset");
  expect(html).toContain("Choose an option");
  expect(html).toContain("Shared with the team");
  expect(isDisabled(tag(html, "c-dismiss"))).toBe(false);
  expect(html).not.toContain('role="radio"');
});

test("a single choice never preselects an option", () => {
  const html = render(card(single));
  expect(html).not.toContain('data-state="checked"');
  expect(html.match(/data-state="unchecked"/g)?.length).toBe(3);
});

test("while the answer is sent the options wait and progress is announced once", () => {
  const html = render(card(single, { busy: true }), "en");
  for (const value of ["work", "home", "none"])
    expect(isDisabled(tag(html, `c-option-${value}`))).toBe(true);
  expect(isDisabled(tag(html, "c-select"))).toBe(true);
  expect(isDisabled(tag(html, "c-dismiss"))).toBe(true);
  expect(tag(html, "c-sending")).toContain('role="status"');
  expect(html.split("Processing decision…").length - 1).toBe(1);
});

test("while another card is decided, no option can be sent", () => {
  const html = render(card(single, { locked: true }), "en");
  expect(isDisabled(tag(html, "c-option-work"))).toBe(true);
  expect(html).not.toContain("Processing decision…");
});

test("an expired question cannot be answered", () => {
  const html = render(card({ ...single, expiresAt: "2000-01-01T00:00:00Z" }), "en");
  expect(isDisabled(tag(html, "c-option-work"))).toBe(true);
  expect(isDisabled(tag(html, "c-dismiss"))).toBe(true);
  expect(html).toContain("This request has expired.");
});

test("an unreadable deadline counts as expired", () => {
  const html = render(card({ ...single, expiresAt: "not a date" }), "en");
  expect(isDisabled(tag(html, "c-option-home"))).toBe(true);
});

test("after a failed send the options stay available to try again", () => {
  const html = render(card(single, { error: "retry" }), "en");
  expect(isDisabled(tag(html, "c-option-work"))).toBe(false);
});

test("a multiple choice still needs the send button and enough picks", () => {
  const html = render(card(many), "en");
  const submit = tag(html, "c-submit");
  expect(submit).not.toBe("");
  expect(isDisabled(submit)).toBe(true);
  expect(html).toContain("Send selection");
  expect(html).toContain("Choose one or more options");
  expect(tag(html, "c-option-work")).toStartWith("<label");
});

test("the copy exists in German too", () => {
  const html = render(card(single, { busy: true }), "de");
  expect(html).toContain(translate("de", "chat.choice.select"));
  expect(html).toContain(translate("de", "chat.decision.processing"));
  expect(html).not.toContain(translate("en", "chat.choice.select"));
  expect(html).not.toContain("chat.");
});

function isolated(name: string, body: () => Promise<void>) {
  test(name, async () => {
    if (process.env[CHILD_FLAG] !== "1") {
      const child = Bun.spawnSync([process.execPath, "test", import.meta.path, "-t", name], {
        env: { ...process.env, [CHILD_FLAG]: "1" },
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(child.exitCode, new TextDecoder().decode(child.stderr)).toBe(0);
      return;
    }
    await body();
  });
}

async function mount() {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: "http://localhost/",
    pretendToBeVisual: true,
  });
  const globals: Record<string, unknown> = {
    window: dom.window,
    document: dom.window.document,
    navigator: dom.window.navigator,
    HTMLElement: dom.window.HTMLElement,
    Node: dom.window.Node,
    MutationObserver: dom.window.MutationObserver,
    Event: dom.window.Event,
    MouseEvent: dom.window.MouseEvent,
    KeyboardEvent: dom.window.KeyboardEvent,
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [key, value] of Object.entries(globals))
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  const { createRoot } = await import("react-dom/client");
  const { TooltipProvider } = await import("@ui/molecules/tooltip");
  const { I18nContext } = await import("@/lib/i18n-context");
  const { i18nValue } = await import("@/components/cockpit/patterns/test-utils");
  const sent: Array<[string, ChoiceAnswer]> = [];
  const root: Root = createRoot(dom.window.document.getElementById("root") as HTMLElement);
  const show = async (
    choice: ChatChoice,
    props: { busy?: boolean; locked?: boolean; error?: DecisionFailure | false } = {},
  ) => {
    await act(async () => {
      root.render(
        <I18nContext.Provider value={i18nValue("en")}>
          <TooltipProvider>
            <ChatChoiceCard
              choice={choice}
              busy={props.busy ?? false}
              locked={props.locked}
              error={props.error ?? false}
              onAnswer={(id, answer) => sent.push([id, answer])}
              testId="c"
            />
          </TooltipProvider>
        </I18nContext.Provider>,
      );
    });
  };
  const element = (id: string) =>
    dom.window.document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const click = async (id: string) => {
    await act(async () => {
      element(id)?.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });
  };
  const key = async (id: string, keyName: string) => {
    await act(async () => {
      const target = element(id);
      target?.focus();
      target?.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", { key: keyName, bubbles: true }),
      );
      target?.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: keyName, bubbles: true }));
    });
  };
  const close = async () => {
    await act(async () => root.unmount());
    dom.window.close();
  };
  return { show, element, click, key, sent, close };
}

isolated("one click sends the option at once, and only that option", async () => {
  const ui = await mount();
  try {
    await ui.show(single);
    await ui.click("c-option-home");
    expect(ui.sent).toEqual([["choice-1", { kind: "one", value: "home" }]]);
    expect(ui.element("c-option-home")?.dataset.state).toBe("checked");
    expect(ui.element("c-option-work")?.dataset.state).toBe("unchecked");
  } finally {
    await ui.close();
  }
});

isolated("moving through the options with the keyboard sends nothing", async () => {
  const ui = await mount();
  try {
    await ui.show(single);
    for (const name of ["ArrowDown", "ArrowUp", "ArrowRight", "Home", "End", "Tab"])
      await ui.key("c-option-work", name);
    expect(ui.sent).toEqual([]);
    expect(ui.element("c-option-work")?.dataset.state).toBe("unchecked");
  } finally {
    await ui.close();
  }
});

isolated("while the answer is sent, further clicks send nothing", async () => {
  const ui = await mount();
  try {
    await ui.show(single);
    await ui.click("c-option-work");
    await ui.show(single, { busy: true });
    await ui.click("c-option-work");
    await ui.click("c-option-home");
    await ui.click("c-dismiss");
    expect(ui.sent).toEqual([["choice-1", { kind: "one", value: "work" }]]);
    expect(ui.element("c-sending")?.textContent).toBe("Processing decision…");
  } finally {
    await ui.close();
  }
});

isolated("after a failed send another click tries again", async () => {
  const ui = await mount();
  try {
    await ui.show(single);
    await ui.click("c-option-work");
    await ui.show(single, { error: "retry" });
    await ui.click("c-option-none");
    expect(ui.sent).toEqual([
      ["choice-1", { kind: "one", value: "work" }],
      ["choice-1", { kind: "one", value: "none" }],
    ]);
    expect(ui.element("c-option-none")?.dataset.state).toBe("checked");
    expect(ui.element("c-option-work")?.dataset.state).toBe("unchecked");
  } finally {
    await ui.close();
  }
});

isolated("a locked or expired question ignores clicks", async () => {
  const ui = await mount();
  try {
    await ui.show(single, { locked: true });
    await ui.click("c-option-work");
    await ui.show({ ...single, expiresAt: "2000-01-01T00:00:00Z" });
    await ui.click("c-option-home");
    await ui.click("c-dismiss");
    expect(ui.sent).toEqual([]);
  } finally {
    await ui.close();
  }
});

isolated("skipping the question sends a dismissal, not an option", async () => {
  const ui = await mount();
  try {
    await ui.show(single);
    await ui.click("c-dismiss");
    expect(ui.sent).toEqual([["choice-1", { kind: "dismiss" }]]);
  } finally {
    await ui.close();
  }
});

isolated("a new question starts without the previous answer marked", async () => {
  const ui = await mount();
  try {
    await ui.show(single);
    await ui.click("c-option-home");
    await ui.show({ ...single, id: "choice-3" });
    expect(ui.element("c-option-home")?.dataset.state).toBe("unchecked");
    await ui.click("c-option-work");
    expect(ui.sent.at(-1)).toEqual(["choice-3", { kind: "one", value: "work" }]);
  } finally {
    await ui.close();
  }
});

isolated("a multiple choice sends only with the button, in option order", async () => {
  const ui = await mount();
  try {
    await ui.show(many);
    await ui.click("c-check-none");
    await ui.click("c-check-work");
    expect(ui.sent).toEqual([]);
    await ui.click("c-submit");
    expect(ui.sent).toEqual([["choice-2", { kind: "many", values: ["work", "none"] }]]);
  } finally {
    await ui.close();
  }
});
