import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { type EvalContext, evaluate, evaluateCheck, toBoolean } from "./functions.ts";
import { checkDialect } from "./regex-dialect.ts";

const ctx = (
  dataModel: EvalContext["dataModel"] = {},
  extra: Partial<EvalContext> = {},
): EvalContext => ({
  dataModel,
  scope: [],
  locale: "en-US",
  timeZone: "UTC",
  ...extra,
});
const value = (expr: unknown, c: EvalContext) => {
  const result = evaluate(expr, c);
  return result.ok ? result.value : result.error.code;
};

describe("data binding", () => {
  test("absolute and relative paths resolve against the scope", () => {
    const model = { company: "Acme", employees: [{ name: "Ada" }, { name: "Bob" }] };
    const item = ctx(model, { scope: ["employees", "1"], index: 1 });
    expect(value({ "@path": "name" }, item)).toBe("Bob");
    expect(value({ "@path": "/company" }, item)).toBe("Acme");
    expect(value({ "@call": "@index", args: { offset: 1 } }, item)).toBe(2);
    expect(value({ "@call": "@index" }, ctx())).toBe("EXECUTION_ERROR");
  });

  test("plain objects resolve nested bindings and unescape @@ keys", () => {
    expect(value({ "@@type": "x", user: { "@path": "/u" } }, ctx({ u: "ada" }))).toEqual({
      "@type": "x",
      user: "ada",
    });
    expect(value({ "@bogus": 1 }, ctx())).toBe("EXPRESSION_ERROR");
  });
});

describe("validation functions", () => {
  const check = (condition: unknown, model = {}) =>
    evaluateCheck(condition, "fallback", ctx(model)).valid;

  test("required, email, length and numeric", () => {
    expect(check({ "@call": "required", args: { value: { "@path": "/a" } } }, { a: "" })).toBe(
      false,
    );
    expect(check({ "@call": "required", args: { value: { "@path": "/a" } } }, { a: "x" })).toBe(
      true,
    );
    expect(check({ "@call": "email", args: { value: "ada@example.com" } })).toBe(true);
    expect(check({ "@call": "email", args: { value: "ada@example" } })).toBe(false);
    expect(check({ "@call": "length", args: { value: "ñéø", min: 3, max: 3 } })).toBe(true);
    expect(check({ "@call": "numeric", args: { value: "42", min: 1, max: 41 } })).toBe(false);
  });

  test("checks coerce booleans and fill the fallback message", () => {
    expect(evaluateCheck({ "@path": "/ok" }, "Needed", ctx({ ok: false }))).toEqual({
      valid: false,
      message: "Needed",
      severity: "error",
    });
    expect(
      evaluateCheck(
        { "@call": "and", args: { values: [{ "@call": "required", args: { value: "x" } }, true] } },
        undefined,
        ctx(),
      ).valid,
    ).toBe(true);
  });

  test("toBoolean follows the A2UI coercion table", () => {
    expect(
      [true, "TRUE", "false", "", 0, 2, null, [], { valid: true }].map((v) => toBoolean(v)),
    ).toEqual([true, true, false, false, false, true, false, false, true]);
  });
});

describe("regex dialect", () => {
  test("spec examples are accepted and rejected as documented", () => {
    for (const ok of ["^[a-z]+@[a-z]+\\.com$", "^(?=.*\\d).{8,}$", "\\w+\\s+\\w+"])
      expect(checkDialect(ok).ok).toBe(true);
    for (const bad of [
      "(a+)+$",
      "(a|ab)*c",
      "\\d+\\s*\\d+",
      "(\\w)\\1",
      "(?<=a)b",
      "(?<n>a)",
      "\\p{L}",
      "a".repeat(257),
    ])
      expect(checkDialect(bad).ok).toBe(false);
  });

  test("an unsafe pattern is an expression error, a long value never matches", () => {
    expect(value({ "@call": "regex", args: { value: "aaa", pattern: "(a+)+" } }, ctx())).toBe(
      "EXPRESSION_ERROR",
    );
    const long = { "@call": "regex", args: { value: "a".repeat(5000), pattern: "a" } };
    expect(value(long, ctx())).toEqual({ valid: false });
  });

  test("checkDialect is total", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 40 }), (pattern) =>
        expect(typeof checkDialect(pattern).ok).toBe("boolean"),
      ),
      { seed: 20261106, numRuns: 200 },
    );
  });
});

describe("formatters", () => {
  test("formatString interpolates paths, functions and escapes", () => {
    const c = ctx({ user: { name: "Ada" }, when: "2026-12-05T14:30:00Z", n: 3 });
    const fmt = (text: string) => value({ "@call": "formatString", args: { value: text } }, c);
    expect(fmt(`Hi \${/user/name}`)).toBe("Hi Ada");
    expect(fmt(`\\\${literal}`)).toBe(`\${literal}`);
    expect(fmt(`\${formatDate(value:\${/when}, format:'MMM d, HH:mm')}`)).toBe("Dec 5, 14:30");
    expect(fmt(`\${pluralize(value:\${/n}, one:'run', other:'runs')}`)).toBe("runs");
  });

  test("numbers, currency and dates follow the locale", () => {
    const de = ctx({}, { locale: "de-DE" });
    expect(value({ "@call": "formatNumber", args: { value: 1234.5, decimals: 1 } }, de)).toBe(
      "1.234,5",
    );
    expect(
      value({ "@call": "formatCurrency", args: { value: 3, currency: "EUR", decimals: 2 } }, de),
    ).toBe("3,00\u00a0€");
    expect(
      value(
        {
          "@call": "formatDate",
          args: { value: "2026-12-05T09:05:00Z", format: "dd.MM.yyyy h a" },
        },
        de,
      ),
    ).toBe("05.12.2026 9 AM");
  });

  test("openUrl needs a user gesture and an http URL", () => {
    const opened: string[] = [];
    const call = { "@call": "openUrl", args: { url: "https://subkit.dev" } };
    expect(value(call, ctx())).toBe("EXPRESSION_ERROR");
    value(call, ctx({}, { userActivation: true, openUrl: (url) => opened.push(url) }));
    expect(opened).toEqual(["https://subkit.dev"]);
  });
});
