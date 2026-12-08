import { describe, expect, test } from "bun:test";
import { RETIRED_GERMAN } from "@shared/i18n/retired-terms.ts";
import { apiKeyLoginRefusal } from "../routes/identity/login.ts";
import { SIGN_IN_COPY } from "./sign-in.ts";
import { approvalCopy } from "./tool-approval.ts";

function texts(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (value && typeof value === "object")
    for (const child of Object.values(value)) texts(child, out);
  return out;
}

const API_KEY_RULE = RETIRED_GERMAN.find((rule) => rule.test("API-Schl\u00fcssel"));

describe("German engine pages use the glossary", () => {
  test("sign-in, approval and login refusal copy name the API-Key", () => {
    const german = [
      ...texts(SIGN_IN_COPY.de),
      ...texts(approvalCopy("de")),
      apiKeyLoginRefusal("de"),
    ];
    expect(API_KEY_RULE).toBeDefined();
    expect(german.filter((text) => API_KEY_RULE?.test(text))).toEqual([]);
    expect(SIGN_IN_COPY.de.method.api_key).toBe("Mit API-Key anmelden");
  });
});
