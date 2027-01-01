import { expect, test } from "bun:test";
import ts from "typescript";
import { callContexts } from "./calm-call-context.test-support";

const FILE = "/fixture.ts";

function analyse(text: string) {
  const source = ts.createSourceFile(FILE, text, ts.ScriptTarget.Latest, true);
  const host: ts.CompilerHost = {
    fileExists: (name) => name === FILE,
    getCanonicalFileName: (name) => name,
    getCurrentDirectory: () => "/",
    getDefaultLibFileName: () => "lib.d.ts",
    getNewLine: () => "\n",
    getSourceFile: (name) => (name === FILE ? source : undefined),
    readFile: () => undefined,
    useCaseSensitiveFileNames: () => true,
    writeFile: () => undefined,
  };
  const checker = ts.createProgram([FILE], { noLib: true }, host).getTypeChecker();
  const calls: ts.CallExpression[] = [];
  const owners = new Map<string, ts.SignatureDeclaration>();
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) calls.push(node);
    if ((ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) && node.name)
      owners.set(node.name.getText(), node);
    if (
      ts.isVariableDeclaration(node) &&
      node.initializer &&
      (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
    )
      owners.set(node.name.getText(), node.initializer);
    ts.forEachChild(node, visit);
  };
  visit(source);
  const resolved: ts.Node[] = [];
  const contexts = callContexts(calls, {
    symbolAt: (node) => {
      resolved.push(node);
      return checker.getSymbolAtLocation(node);
    },
    typeAt: (node) => checker.getTypeAtLocation(node),
    returnValues: () => undefined,
  });
  return {
    callers: (name: string) =>
      contexts.callers(owners.get(name)!).map((call) => call.getText(source)),
    owners,
    calls,
    resolved,
  };
}

test("callers finds the direct and member calls of declarations, arrows and methods", () => {
  const { callers } = analyse(`
    function declared(value: number) {}
    const arrow = (value: number) => {};
    const unused = () => {};
    class Box { open(value: number) {} }
    const box = new Box();
    declared(1); arrow(2); box.open(3); declared(4);
    function other(declared: (value: number) => void) { declared(5); }
  `);
  expect(callers("declared")).toEqual(["declared(1)", "declared(4)"]);
  expect(callers("arrow")).toEqual(["arrow(2)"]);
  expect(callers("open")).toEqual(["box.open(3)"]);
  expect(callers("unused")).toEqual([]);
});

test("bug #1826: callers resolves each call once, however many functions are asked about", () => {
  const names = Array.from({ length: 20 }, (_, index) => `handler${index}`);
  const { callers, calls, owners, resolved } = analyse(
    names.map((name) => `function ${name}() {} ${name}(); ${name}();`).join("\n"),
  );
  expect(owners.size).toBe(20);
  for (const name of names) expect(callers(name)).toEqual([`${name}()`, `${name}()`]);
  expect(resolved).toHaveLength(calls.length);
});
