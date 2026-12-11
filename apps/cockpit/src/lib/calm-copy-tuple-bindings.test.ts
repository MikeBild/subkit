import { expect, test } from "bun:test";
import ts from "typescript";
import { substitutionUses } from "./calm-copy-substitutions.test-support";

for (const body of [
  'const values: readonly [Record<string,string>] = [branch ? {} : {origin:"url"}]; t("missing",values[0]);',
  'const index = 0 as const; const values: readonly [Record<string,string>] = [branch ? {} : {origin:"url"}]; t("missing",values[index]);',
  'const values: readonly [Record<string,string>] = [{origin:"url"}]; t("supplied",values[0]);',
  'const values: readonly [readonly [Record<string,string>]] = [[branch ? {} : {origin:"url"}]]; t("missing",values[0][0]);',
  'const values: readonly [{values:Record<string,string>}] = [{values:branch ? {} : {origin:"url"}}]; t("missing",values[0].values);',
  'const values: readonly [Record<string,string>,Record<string,string>] = [{origin:"url"},{}]; const index = branch ? 0 : 1; t("missing",values[index]);',

  'const [values]: readonly [Record<string,string>] = [branch ? {} : {origin:"url"}] as const; t("missing",values);',
  'const [,values]: readonly [number,Record<string,string>] = [1,branch ? {} : {origin:"url"}]; const alias=values; t("missing",alias);',
  'const [[values]]: readonly [readonly [Record<string,string>]] = [[branch ? {} : {origin:"url"}]]; t("missing",values);',
  'const { selected: [values] }: {selected: readonly [Record<string,string>]} = {selected:[branch ? {} : {origin:"url"}]}; t("missing",values);',
  'const [values = {origin:"url"}]: readonly [Record<string,string>?] = [branch ? undefined : {}]; t("missing",values);',
  'const [values]: readonly [Record<string,string>] = [...([branch ? {} : {origin:"url"}] as const)]; t("missing",values);',
  'function selected(): readonly [Record<string,string>] { return [branch ? {} : {origin:"url"}]; } const [values]=selected(); t("missing",values);',
  'function message(key:string, [values]: readonly [Record<string,string>]) { t(key,values); } message("missing",[{}]); message("supplied",[{origin:"url"}]);',
  'const [values]: readonly [Record<string,string>] = [{origin:"url"}]; t("supplied",values);',
  'const [values = {origin:"url"}]: readonly [Record<string,string>?] = []; t("supplied",values);',
])
  test(`R8 typed tuple bindings preserve executed key/substitution pairs: ${body}`, () => {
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
