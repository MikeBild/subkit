import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { CONFIRMATION_TARGET_MAX } from "@shared/device/protocol.ts";
import type { DeviceStep } from "../../instruction-cover/job.ts";
import { bindingHash, confirmationQuestion, confirmationTarget } from "./confirm.ts";

const step = (over: Partial<DeviceStep> = {}): DeviceStep => ({
  kind: "device",
  job_id: "j",
  capability: "browser",
  phase: "commit",
  always_ask: "payment",
  name: "Jetzt kaufen",
  target: "https://shop.example.com",
  values: [],
  quote: null,
  ...over,
});

describe("the confirmation card", () => {
  test("names the element, the page and the values exactly", () => {
    expect(confirmationTarget("browser_press", step(), "de")).toBe(
      "„Jetzt kaufen“ auf shop.example.com anklicken · kann eine Zahlung oder Bestellung auslösen",
    );
    expect(
      confirmationTarget(
        "browser_press",
        step({ always_ask: null, name: null, target: null, values: ["a@b.c", ""] }),
        "en",
      ),
    ).toBe("browser_press · “a@b.c” · “”");
    expect(
      confirmationTarget("computer_press", step({ target: "Mail", values: ["Hi"] }), "en"),
    ).toBe("Jetzt kaufen · Mail · can trigger a payment or an order · “Hi”");
  });

  test("says what happens on which page", () => {
    const plain = step({ always_ask: null, name: "Offer", url: "https://shop.example.com/a?x=1" });
    const of = (tool: string, over: Partial<DeviceStep> = {}, gesture = {}) =>
      confirmationTarget(tool, { ...plain, ...over }, "en", gesture);
    expect(of("browser_open")).toBe("Open shop.example.com/a");
    expect(of("browser_open", { url: "https://shop.example.com/" })).toBe("Open shop.example.com");
    expect(of("browser_open", { url: null })).toBe("Open shop.example.com");
    expect(of("browser_press", {}, { role: "link" })).toBe(
      "Open the link “Offer” on shop.example.com",
    );
    expect(of("browser_press", {}, { role: "button" })).toBe("Click “Offer” on shop.example.com");
    expect(of("browser_press", { name: "" })).toBe("Click an unnamed element on shop.example.com");
    expect(of("browser_press", {}, { key: "Enter" })).toBe("Press “Enter” on shop.example.com");
    expect(of("browser_fill", { values: ["1"] })).toBe("Fill in “Offer” on shop.example.com · “1”");
    expect(of("browser_fill", { name: null })).toBe("browser_fill · https://shop.example.com");
    expect(of("browser_wait")).toBe("Offer · https://shop.example.com");
    expect(of("browser_press", { target: "http://shop.example.com" })).toBe(
      "Click “Offer” on http://shop.example.com",
    );
  });

  test("stays inside the card's limit", () => {
    const long = confirmationTarget("t", step({ values: ["x".repeat(600)] }), "de");
    expect(long).toHaveLength(CONFIRMATION_TARGET_MAX);
    expect(long.endsWith("…")).toBe(true);
    const exact = confirmationTarget(
      "t",
      step({
        always_ask: null,
        name: "n",
        target: null,
        values: ["x".repeat(CONFIRMATION_TARGET_MAX - 6)],
      }),
      "de",
    );
    expect(exact).toHaveLength(CONFIRMATION_TARGET_MAX);
    expect(exact.endsWith("“")).toBe(true);
  });

  test("the binding hash changes with any bound part", () => {
    const base = { device_id: "d", kind: "browser.press", args: { ref: "e1" }, target: "t" };
    const hash = bindingHash(base);
    expect(hash).toBe(
      createHash("sha256")
        .update(JSON.stringify(["local_step", "d", "browser.press", { ref: "e1" }, "t"]))
        .digest("hex"),
    );
    expect(bindingHash({ ...base })).toBe(hash);
    for (const changed of [
      { ...base, device_id: "e" },
      { ...base, kind: "browser.fill" },
      { ...base, args: { ref: "e2" } },
      { ...base, target: "u" },
    ]) {
      expect(bindingHash(changed)).not.toBe(hash);
    }
  });

  test("the question in both languages", () => {
    expect(confirmationQuestion("de", "X")).toBe("Soll SubKit das auf deinem Gerät ausführen? X");
    expect(confirmationQuestion("en", "X")).toBe("Should SubKit do this on your device? X");
  });
});

test("a long name hides neither its end nor the site nor the effect", () => {
  const name = `Show details ${"x".repeat(900)} pay now`;
  const card = confirmationTarget("browser_press", step({ name, always_ask: "payment" }), "en");
  expect(card).toContain("Show details");
  expect(card).toContain("pay now");
  expect(card).toContain("can trigger a payment or an order");
});

test("a long list of recipients says how many are not shown", () => {
  const values = Array.from({ length: 30 }, (_, i) => `person-${i}@example.org`);
  const card = confirmationTarget("browser_press", step({ always_ask: null, values }), "en");
  expect(card.length).toBeLessThanOrEqual(CONFIRMATION_TARGET_MAX);
  const shown = values.filter((value) => card.includes(value)).length;
  expect(card.endsWith(` · +${30 - shown}`)).toBe(true);
});
