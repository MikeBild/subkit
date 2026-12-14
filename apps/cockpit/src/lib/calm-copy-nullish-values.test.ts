import { expect, test } from "bun:test";
import ts from "typescript";
import { substitutionUses } from "./calm-copy-substitutions.test-support";

for (const expression of [
  '({origin:"url"} as Record<string,string>) ?? {}',
  '({} as Record<string,string>) ?? {origin:"url"}',
  "(undefined as Record<string,string> | undefined) ?? {}",
  "(null as Record<string,string> | null) ?? {}",
  '(branch ? undefined : {origin:"url"}) ?? {}',
  '(branch ? null : {origin:"url"}) ?? {origin:"url"}',
  '(branch ? undefined : {}) ?? {origin:"url"}',
  '(branch ? null : undefined) ?? (other ? {} : {origin:"url"})',
  '(branch ? undefined : {origin:"url"}) ?? (other ? null : undefined) ?? {}',
  "selected ?? {}",
  "getValues() ?? {}",
  "container.values ?? {}",
])
  test(`R8 nullish values match executed alternatives: ${expression}`, () => {
    const body = `const selected: Record<string,string> | undefined = branch ? undefined : {origin:"url"};
      const container = {values:selected};
      const getValues = () => selected;
      t("message", ${expression});`;
    const executed = new Set<string>();
    for (const branch of [false, true])
      for (const other of [false, true])
        new Function("t", "branch", "other", ts.transpile(body))(
          (key: string, values = {}) =>
            executed.add(JSON.stringify([key, Object.keys(values).sort()])),
          branch,
          other,
        );
    const uses = substitutionUses(
      `declare const branch:boolean; declare const other:boolean; ${body}`,
    );
    expect(
      new Set(
        [...uses].flatMap(([key, uses]) =>
          uses.map((values) => JSON.stringify([key, Object.keys(values).sort()])),
        ),
      ),
    ).toEqual(executed);
  });
