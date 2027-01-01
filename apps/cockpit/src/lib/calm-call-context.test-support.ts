import ts from "typescript";

type Analysis = {
  symbolAt: (node: ts.Node) => ts.Symbol | undefined;
  typeAt: (node: ts.Node) => ts.Type;
  returnValues: (call: ts.CallExpression) => ts.Expression[] | undefined;
};

export function callContexts(allCalls: ts.CallExpression[], analysis: Analysis) {
  let observed: Set<ts.ParameterDeclaration> | undefined;
  const indexed = new Map<ts.SignatureDeclaration, ts.CallExpression[]>();
  const active = new Map<ts.SignatureDeclaration, ts.CallExpression>();
  const argumentsByCall = new Map<ts.CallExpression, ts.Expression[]>();
  const directCalls = allCalls.filter((call) => ts.isIdentifier(call.expression));
  const memberCalls = new Map<string, ts.CallExpression[]>();
  for (const call of allCalls)
    if (ts.isPropertyAccessExpression(call.expression)) {
      const name = call.expression.name.text;
      memberCalls.set(name, [...(memberCalls.get(name) ?? []), call]);
    }
  const targets = new Map<ts.CallExpression[], Map<ts.Node, ts.CallExpression[]>>();
  const callsByTarget = (calls: ts.CallExpression[]) => {
    const known = targets.get(calls);
    if (known) return known;
    const grouped = new Map<ts.Node, ts.CallExpression[]>();
    const add = (target: ts.Node, call: ts.CallExpression) => {
      const group = grouped.get(target);
      if (group) group.push(call);
      else grouped.set(target, [call]);
    };
    for (const call of calls) {
      const target = analysis.symbolAt(call.expression)?.valueDeclaration;
      if (!target) continue;
      add(target, call);
      if (ts.isVariableDeclaration(target) && target.initializer) add(target.initializer, call);
    }
    targets.set(calls, grouped);
    return grouped;
  };
  const callers = (owner: ts.SignatureDeclaration) => {
    const selected = active.get(owner);
    if (selected) return [selected];
    if (!indexed.has(owner)) {
      const members = owner.name ? memberCalls.get(owner.name.getText()) : undefined;
      indexed.set(owner, [
        ...(callsByTarget(directCalls).get(owner) ?? []),
        ...(members ? (callsByTarget(members).get(owner) ?? []) : []),
      ]);
    }
    return indexed.get(owner)!;
  };
  const defaulted = (
    node: ts.Node | undefined,
    fallback: ts.Expression | undefined,
    seen = new Set<ts.Node>(),
  ): (ts.Node | undefined)[] => {
    if (!node || analysis.typeAt(node).flags & ts.TypeFlags.Undefined) return [fallback];
    if (!fallback || seen.has(node)) return [node];
    seen = new Set(seen).add(node);
    if (ts.isConditionalExpression(node))
      return [
        ...defaulted(node.whenTrue, fallback, seen),
        ...defaulted(node.whenFalse, fallback, seen),
      ];
    if (
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isTypeAssertionExpression(node) ||
      ts.isSatisfiesExpression(node) ||
      ts.isNonNullExpression(node)
    )
      return defaulted(node.expression, fallback, seen);
    const target = analysis.symbolAt(node)?.valueDeclaration;
    if (target && ts.isVariableDeclaration(target) && target.initializer)
      return defaulted(target.initializer, fallback, seen);
    if (ts.isCallExpression(node)) {
      const returns = analysis.returnValues(node);
      if (returns) return returns.flatMap((value) => defaulted(value, fallback, seen));
    }
    return [node];
  };
  const parameters = (node: ts.Node, normalize: (call: ts.CallExpression) => ts.Expression[][]) => {
    const declaration = ts.isParameter(node) ? node : analysis.symbolAt(node)?.valueDeclaration;
    if (!declaration || !ts.isParameter(declaration) || !ts.isFunctionLike(declaration.parent))
      return undefined;
    observed?.add(declaration);
    const owner = declaration.parent;
    const calls = callers(owner as ts.SignatureDeclaration);
    if (!calls.length) return undefined;
    const position = owner.parameters.indexOf(declaration);
    return calls.flatMap((call) =>
      (argumentsByCall.has(call) ? [argumentsByCall.get(call)!] : normalize(call)).flatMap((args) =>
        defaulted(args[position], declaration.initializer),
      ),
    );
  };
  const within = (
    node: ts.Node,
    normalize: (call: ts.CallExpression) => ts.Expression[][],
    run: () => void,
    seen = new Set<ts.Node>(),
  ) => {
    let owner = node.parent;
    while (owner && !ts.isFunctionLike(owner)) owner = owner.parent;
    if (!owner || active.has(owner as ts.SignatureDeclaration) || seen.has(owner)) {
      run();
      return;
    }
    const actual = callers(owner as ts.SignatureDeclaration);
    if (!actual.length) {
      within(owner, normalize, run, new Set(seen).add(owner));
      return;
    }
    for (const call of actual)
      within(
        call,
        normalize,
        () => {
          for (const args of normalize(call)) {
            active.set(owner as ts.SignatureDeclaration, call);
            argumentsByCall.set(call, args);
            try {
              run();
            } finally {
              active.delete(owner as ts.SignatureDeclaration);
              argumentsByCall.delete(call);
            }
          }
        },
        new Set(seen).add(owner),
      );
  };
  const observesParameters = (run: () => void) => {
    const prior = observed;
    const current = new Set<ts.ParameterDeclaration>();
    observed = current;
    try {
      run();
      return current.size > 0;
    } finally {
      observed = prior;
    }
  };
  return { callers, parameters, within, argumentsByCall, observesParameters };
}
