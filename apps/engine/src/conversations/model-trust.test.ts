import { describe, expect, test } from "bun:test";
import { writesModelChecked } from "./model-trust.ts";

const cloud = { provider: "anthropic", providers: { anthropic: { base_url: "" } } };
const localServer = {
  provider: "openai",
  providers: { openai: { base_url: "http://127.0.0.1:11434/v1" } },
};

describe("writes and the model check", () => {
  test("server mode trusts every configured model as before", () => {
    expect(writesModelChecked("server", { provider: "mock", providers: {} })).toBe(true);
    expect(writesModelChecked("server", localServer)).toBe(true);
  });

  test("local mode counts only a cloud provider at its own address as checked", () => {
    expect(writesModelChecked("local_workspace", cloud)).toBe(true);
    expect(writesModelChecked("local_workspace", localServer)).toBe(false);
    expect(writesModelChecked("local_workspace", { provider: "mock", providers: {} })).toBe(false);
  });
});
