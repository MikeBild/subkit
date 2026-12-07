import { expect, test } from "bun:test";
import baseline from "./calm-copy.allowed.json";
import ceiling from "./calm-copy.baseline.json";
import { baselineErrors, copy, violations } from "./calm-copy.test-support";

test("AC-6/8: raw placeholders stay technical and exceptions only shrink", () => {
  expect(baselineErrors(violations(copy, "R7"), baseline.R7, ceiling.R7)).toEqual([]);
});
for (const catalog of ["cockpit", "desktop"])
  for (const locale of ["de", "en"]) {
    for (const term of ["{reason}", "{code}", "{error}"]) {
      test(`AC-6: rejects ${catalog}/${locale} sentence containing ${term}`, () => {
        const entry = { catalog, locale, key: "example.sentence", text: `Failed: ${term}` };
        expect(violations([entry], "R7")).toHaveLength(1);
        expect(violations([{ ...entry, key: "example.technical.raw" }], "R7")).toEqual([]);
      });
    }
  }
test("AC-8: additions, stale exceptions and cross-locale/key exemptions are rejected", () => {
  expect(baselineErrors(["old", "new"], ["old", "new"], ["old"])).toEqual(["growth: new"]);
  expect(baselineErrors([], ["old"], ["old"])).toEqual(["stale: old"]);
  expect(baselineErrors([], [], ["old"])).toEqual([]);
  const original = { catalog: "cockpit", locale: "de", key: "x", text: "{error}" };
  const ids = violations([original], "R7");
  for (const change of [{ catalog: "desktop" }, { locale: "en" }, { key: "y" }]) {
    expect(
      baselineErrors(violations([{ ...original, ...change }], "R7"), ids, ids).some((e) =>
        e.startsWith("new:"),
      ),
    ).toBe(true);
  }
});

test("AC-8: the original exception ceiling cannot be silently extended", () => {
  const hash = new Bun.CryptoHasher("sha256").update(JSON.stringify(ceiling)).digest("hex");
  expect(hash).toBe("4f37585e8b0c6059a1210840deb5506dcef526b53ae507cb94f6dc4af946b854");
});
test("AC-6: engine-sentence, model-failure and desktop producers reach the check", () => {
  expect(copy.some((entry) => entry.catalog === "desktop" && entry.key === "tray.open")).toBe(true);
  expect(copy.some((entry) => entry.key === "engine.code.sensitive_execution_failure")).toBe(true);
  expect(copy.some((entry) => entry.key.startsWith("modelFailure."))).toBe(true);
});
