import { expect, test } from "bun:test";
import ts from "typescript";
import { substitutionUses } from "./calm-copy-substitutions.test-support";

for (const body of [
  't(branch ? "supplied" : "plain", branch ? {origin:"url"} : {});',
  't(branch ? "missing" : "plain", branch ? {} : {origin:"url"});',
  'const key = branch ? "supplied" : "plain"; const values = branch ? {origin:"url"} : {}; t(key,values);',
  'const alias = branch; t(branch ? "supplied" : "plain", alias ? {origin:"url"} : {});',
  't(branch ? "supplied" : "plain", !branch ? {} : {origin:"url"});',
  'const selected={key:branch ? "supplied" : "plain",values:branch ? {origin:"url"} : {}}; t(selected.key,selected.values);',
  'function message(key:string,values:Record<string,string>) { t(key,values); } message(branch ? "supplied" : "plain",branch ? {origin:"url"} : {});',
  't(branch ? "maybe" : "plain", other ? {origin:"url"} : {});',
])
  test(`R8 correlated arguments preserve executed pairs: ${body}`, () => {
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
      `declare const branch: boolean; declare const other: boolean; ${body}`,
    );
    expect(
      new Set(
        [...uses].flatMap(([key, uses]) =>
          uses.map((values) => JSON.stringify([key, Object.keys(values).sort()])),
        ),
      ),
    ).toEqual(executed);
  });
