import ts from "typescript";

export function branchContext(symbolAt: (node: ts.Node) => ts.Symbol | undefined) {
  const selected = new Map<ts.Node, boolean>();
  let observed: Set<ts.Node> | undefined;
  const condition = (
    node: ts.Node,
    inverted = false,
    seen = new Set<ts.Node>(),
  ): { node: ts.Node; inverted: boolean } => {
    if (seen.has(node)) return { node, inverted };
    seen = new Set(seen).add(node);
    if (
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isNonNullExpression(node)
    )
      return condition(node.expression, inverted, seen);
    if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken)
      return condition(node.operand, !inverted, seen);
    const declaration = symbolAt(node)?.valueDeclaration;
    if (
      declaration &&
      ts.isVariableDeclaration(declaration) &&
      declaration.parent.flags & ts.NodeFlags.Const
    ) {
      if (declaration.initializer) return condition(declaration.initializer, inverted, seen);
      return { node: declaration, inverted };
    }
    if (declaration && ts.isParameter(declaration)) return { node: declaration, inverted };
    return { node, inverted };
  };
  const alternatives = (node: ts.ConditionalExpression): ts.Expression[] => {
    const key = condition(node.condition);
    const decision = selected.get(key.node);
    if (decision === undefined) {
      observed?.add(key.node);
      return [node.whenTrue, node.whenFalse];
    }
    return [decision !== key.inverted ? node.whenTrue : node.whenFalse];
  };
  const within = <T>(resolve: () => T, consume: (result: T) => void): void => {
    const prior = observed;
    const encountered = new Set<ts.Node>();
    observed = encountered;
    let result: T;
    try {
      result = resolve();
    } finally {
      observed = prior;
    }
    const next = [...encountered].find((node) => !selected.has(node));
    if (!next) {
      consume(result);
      return;
    }
    try {
      for (const decision of [false, true]) {
        selected.set(next, decision);
        within(resolve, consume);
      }
    } finally {
      selected.delete(next);
    }
  };
  return { alternatives, within };
}
