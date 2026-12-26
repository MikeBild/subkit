import { describe, expect, test } from "bun:test";
import { HIDDEN_VALUE } from "@shared/device/hidden-value.ts";
import { command, live, ok, outputOf, setup } from "./actions.fixture.ts";
import { FIELD_VALUES_SCRIPT } from "./private-values.ts";

const CODE = "482913";
const snapshot = command("browser.snapshot", {});
const probe = { ready: "complete", status: 200, check: false, text: 4000 };

function signedIn() {
  return setup(
    { url: "https://shop.example.com/cb?code=abc&lang=en#token=x", title: "Account" },
    {
      extra: {
        agent_browser_snapshot: () =>
          ok({
            origin: "https://shop.example.com/cb?code=abc",
            snapshot: `- textbox "One-time code" [ref=e1]: ${CODE}\n  - StaticText "${CODE}"\n- button "Buy" [ref=e2]`,
          }),
        agent_browser_eval: (args) =>
          ok({
            result: JSON.stringify(
              args.script === FIELD_VALUES_SCRIPT ? [{ value: CODE, secret: true }] : probe,
            ),
          }),
        agent_browser_get_text: () => ok({ text: `Your code ${CODE} is valid` }),
      },
    },
  );
}

describe("after the person handed the browser back", () => {
  test("typed values and sign-in codes stay on the device, in later snapshots too", async () => {
    const { adapter } = signedIn();
    await adapter.handedBack(undefined, []);
    for (let i = 0; i < 2; i += 1) {
      const output = outputOf(await adapter.execute(snapshot, live()));
      expect(JSON.stringify(output)).not.toContain(CODE);
      expect(JSON.stringify(output)).not.toContain("abc");
      expect(JSON.stringify(output)).toContain(HIDDEN_VALUE);
      expect(output.url).toBe("https://shop.example.com/cb?lang=en");
    }
  });

  test("reading the text of the page first does not reveal it either", async () => {
    const { adapter } = signedIn();
    await adapter.handedBack(undefined, []);
    const extract = command("browser.extract", {});
    const output = outputOf(await adapter.execute(extract, live()));
    expect(JSON.stringify(output)).not.toContain(CODE);
    expect(JSON.stringify(output)).toContain("is valid");
  });

  test("what was typed in one chat stays hidden in every chat of the person", async () => {
    const chat = (name: string, person = "0") => `p${person.repeat(16)}-c${name.repeat(32)}`;
    const { adapter } = setup(
      { url: "https://shop.example.com/account", title: "Account" },
      {
        extra: {
          agent_browser_snapshot: () =>
            ok({ snapshot: '- StaticText "Signed in: me@example.org"' }),
        },
      },
    );
    await adapter.handedBack(chat("a"), [{ value: "me@example.org", secret: false }]);
    const seen = async (partition: string) =>
      JSON.stringify(
        outputOf(await adapter.execute(command("browser.snapshot", { partition }), live())),
      );
    expect(await seen(chat("a"))).not.toContain("me@example.org");
    expect(await seen(chat("b"))).not.toContain("me@example.org");
    expect(await seen(chat("a", "1"))).toContain("me@example.org");
  });

  test("a value that has left the page is known from typing", async () => {
    const { adapter } = setup(
      { url: "https://shop.example.com/step-2", title: "me@example.org" },
      {
        extra: {
          agent_browser_snapshot: () =>
            ok({ snapshot: '- StaticText "Code sent to me@example.org"' }),
        },
      },
    );
    await adapter.handedBack(undefined, [{ value: "me@example.org", secret: false }]);
    const output = outputOf(await adapter.execute(snapshot, live()));
    expect(JSON.stringify(output)).not.toContain("me@example.org");
  });

  test("without a handover SubKit sees what it typed itself", async () => {
    const output = outputOf(await signedIn().adapter.execute(snapshot, live()));
    expect(JSON.stringify(output)).toContain(CODE);
  });
});

describe("opening a page that does not answer in time", () => {
  const open = command("browser.open", { url: "https://shop.example.com/b" });
  const slow = (page: { url: string; title: string }, lands: string | null) =>
    setup(page, {
      extra: {
        agent_browser_open: () => {
          if (lands !== null) page.url = lands;
          return Promise.resolve({ ok: false, code: "browser_timeout", error: "slow" });
        },
      },
    });

  test("the page that was open before is not taken for the new one", async () => {
    const { adapter } = slow({ url: "https://shop.example.com/a", title: "" }, null);
    await adapter.execute(snapshot, live());
    expect(await adapter.execute(open, live())).toMatchObject({ code: "browser_timeout" });
  });

  test("after a handover only the named address counts", async () => {
    const { adapter } = slow({ url: "https://shop.example.com/a", title: "" }, null);
    await adapter.handedBack(undefined, []);
    expect(await adapter.execute(open, live())).toMatchObject({ code: "browser_timeout" });
  });

  test.each(["https://shop.example.com/b", "https://shop.example.com/de/b"])(
    "a slow page that did arrive at %s is read",
    async (lands) => {
      const { adapter } = slow({ url: "https://shop.example.com/a", title: "" }, lands);
      await adapter.execute(snapshot, live());
      expect((await adapter.execute(open, live())).status).toBe("done");
    },
  );
});
