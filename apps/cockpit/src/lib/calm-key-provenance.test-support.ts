import ts from "typescript";

export function keyProvenance(program: ts.Program) {
  const checker = program.getTypeChecker();
  const allCalls: ts.CallExpression[] = [];
  const symbolAt = (node: ts.Node) => {
    const symbol = checker.getSymbolAtLocation(node);
    return symbol && symbol.flags & ts.SymbolFlags.Alias
      ? checker.getAliasedSymbol(symbol)
      : symbol;
  };
  const index = (node: ts.Node) => {
    if (ts.isCallExpression(node)) allCalls.push(node);
    ts.forEachChild(node, index);
  };
  for (const source of program.getSourceFiles())
    if (!source.isDeclarationFile && !source.fileName.includes("node_modules")) index(source);
  const calls = new Map<ts.SignatureDeclaration, ts.CallExpression[]>();
  const pushes = new Map<ts.Symbol, ts.Expression[]>();
  const callers = (owner: ts.SignatureDeclaration) => {
    if (!calls.has(owner))
      calls.set(
        owner,
        allCalls.filter((call) => {
          const expression = call.expression;
          if (
            !ts.isIdentifier(expression) &&
            !(
              ts.isPropertyAccessExpression(expression) &&
              owner.name &&
              expression.name.text === owner.name.getText()
            )
          )
            return false;
          const target = symbolAt(expression)?.valueDeclaration;
          return (
            target === owner ||
            (target && ts.isVariableDeclaration(target) && target.initializer === owner)
          );
        }),
      );
    return calls.get(owner)!;
  };
  const pushed = (symbol: ts.Symbol) => {
    if (!pushes.has(symbol))
      pushes.set(
        symbol,
        allCalls.flatMap((call) =>
          ts.isPropertyAccessExpression(call.expression) &&
          call.expression.name.text === "push" &&
          symbolAt(call.expression.expression) === symbol
            ? [...call.arguments]
            : [],
        ),
      );
    return pushes.get(symbol)!;
  };
  const typeKeys = (node: ts.Node): string[] => {
    const type = checker.getTypeAtLocation(node);
    const alternatives = type.isUnion() ? type.types : [type];
    return alternatives.every((part) => part.isStringLiteral())
      ? alternatives.map((part) => (part as ts.StringLiteralType).value)
      : [];
  };
  const resolve = (node: ts.Node, path: string[] = [], seen = new Set<ts.Node>()): string[] => {
    if (seen.has(node)) return [];
    seen = new Set(seen).add(node);
    const next = (value: ts.Node, projection = path) => resolve(value, projection, seen);
    if (ts.isStringLiteralLike(node)) return path.length ? [] : [node.text];
    if (
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isTypeAssertionExpression(node) ||
      ts.isNonNullExpression(node) ||
      ts.isSatisfiesExpression(node)
    )
      return next(node.expression);
    if (ts.isConditionalExpression(node)) {
      const yes = next(node.whenTrue);
      const no = next(node.whenFalse);
      return yes.length && no.length ? [...yes, ...no] : [];
    }
    if (ts.isArrayLiteralExpression(node))
      return node.elements.flatMap((item) =>
        next(ts.isSpreadElement(item) ? item.expression : item),
      );
    if (ts.isObjectLiteralExpression(node) && path.length) {
      const [name, ...rest] = path;
      return node.properties.flatMap((property) => {
        if (ts.isSpreadAssignment(property)) return next(property.expression);
        if (
          !property.name ||
          (name !== "*" && property.name.getText().replace(/["']/g, "") !== name)
        )
          return [];
        return ts.isPropertyAssignment(property)
          ? next(property.initializer, rest)
          : ts.isShorthandPropertyAssignment(property)
            ? next(property.name, rest)
            : [];
      });
    }
    if (ts.isPropertyAccessExpression(node))
      return next(node.expression, [node.name.text, ...path]);
    if (ts.isElementAccessExpression(node)) {
      const keys = typeKeys(node.argumentExpression);
      return (keys.length ? keys : ["*"]).flatMap((key) => next(node.expression, [key, ...path]));
    }
    if (ts.isCallExpression(node)) {
      if (
        ts.isPropertyAccessExpression(node.expression) &&
        ["find", "filter"].includes(node.expression.name.text)
      )
        return next(node.expression.expression);
      const target = checker.getResolvedSignature(node)?.declaration;
      if (target && "body" in target && target.body) {
        const body = target.body as ts.ConciseBody;
        if (!ts.isBlock(body)) return next(body);
        const results: string[] = [];
        const returns = (child: ts.Node) => {
          if (ts.isReturnStatement(child) && child.expression)
            results.push(...next(child.expression));
          else if (!ts.isFunctionLike(child)) ts.forEachChild(child, returns);
        };
        returns(body);
        return results;
      }
    }
    const symbol = symbolAt(node);
    const declaration = symbol?.valueDeclaration;
    if (declaration && ts.isVariableDeclaration(declaration) && declaration.initializer)
      return [
        ...next(declaration.initializer),
        ...(ts.isArrayLiteralExpression(declaration.initializer) ? pushed(symbol!) : []).flatMap(
          (value) => next(value),
        ),
      ];
    if (declaration && ts.isParameter(declaration)) {
      const owner = declaration.parent;
      if (ts.isArrowFunction(owner) || ts.isFunctionExpression(owner)) {
        const call = owner.parent;
        if (
          ts.isCallExpression(call) &&
          ts.isPropertyAccessExpression(call.expression) &&
          call.expression.name.text === "map" &&
          owner.parameters[0] === declaration
        )
          return next(call.expression.expression);
      }
      if (ts.isFunctionLike(owner)) {
        const position = owner.parameters.indexOf(declaration);
        const actual = callers(owner as ts.SignatureDeclaration);
        if (actual?.length)
          return actual.flatMap((call) =>
            call.arguments[position] ? next(call.arguments[position]) : [],
          );
      }
    }
    if (path.length) return [];
    if (declaration && ts.isParameter(declaration)) return typeKeys(node);
    const type = checker.getTypeAtLocation(node);
    return type.isStringLiteral() ? [type.value] : [];
  };
  return (node: ts.Node) => [...new Set(resolve(node))];
}
