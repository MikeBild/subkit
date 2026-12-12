import { expect, test } from "bun:test";
import ts from "typescript";
import { substitutionUses } from "./calm-copy-substitutions.test-support";

for (const body of [
  'const message = (values: Record<string, string>) => t("missing", values); message(branch ? {} : { origin: "url" });',
  'function message(key: string, values: Record<string, string>) { t(key, values); } message("missing", {}); message("supplied", { origin: "url" });',
  'function message(key: string, values: Record<string, string>) { const alias = values; t(key, alias); } message("missing", {}); message("supplied", { origin: "url" });',
  'function message(key: string, values: Record<string, string>) { t(key, values); } function forward(key: string, values: Record<string, string>) { message(key, values); } forward("missing", {}); forward("supplied", { origin: "url" });',
  'function message(key: string, values: Record<string, string>) { t(key, values); } message(...(branch ? ["missing", {}] as const : ["supplied", { origin: "url" }] as const));',
  'function message(values: Record<string, string> = { origin: "url" }) { t("missing", values); } message(branch ? undefined : {});',
  'function message({values}: { values: Record<string, string> }) { t("missing", values); } message({ values: branch ? {} : { origin: "url" } });',
  'function message(selected: { values: Record<string, string> }) { t("missing", selected.values); } message({ values: branch ? {} : { origin: "url" } });',
])
  test(`R8 forwarded values preserve executed key/substitution pairs: ${body}`, () => {
    const executed = new Set<string>();
    for (const branch of [false, true])
      new Function("t", "branch", ts.transpile(body))(
        (key: string, values = {}) =>
          executed.add(JSON.stringify([key, Object.keys(values).sort()])),
        branch,
      );
    const uses = substitutionUses(`declare const branch: boolean; ${body}`);
    expect(
      new Set(
        [...uses].flatMap(([key, uses]) =>
          uses.map((values) => JSON.stringify([key, Object.keys(values).sort()])),
        ),
      ),
    ).toEqual(executed);
  });
