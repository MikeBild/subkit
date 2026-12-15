import ts from "typescript";

type Analysis = {
  parameterValues: (node: ts.Node) => (ts.Node | undefined)[] | undefined;
  bindingValues: (node: ts.Node) => (ts.Node | undefined)[] | undefined;
  propertyValues: (node: ts.Node, name: string) => (ts.Node | undefined)[];
  conditionalValues: (node: ts.ConditionalExpression) => ts.Expression[];
  propertyKeys: (node: ts.Node) => string[];
  returnValues: (call: ts.CallExpression) => ts.Expression[] | undefined;
  tupleElements: (node: ts.Expression) => ts.Expression[] | undefined;
  typeAt: (node: ts.Node) => ts.Type;
  symbolAt: (node: ts.Node) => ts.Symbol | undefined;
};

export function translatorArguments(checker: ts.TypeChecker, analysis: Analysis) {
  const unwrap = (node: ts.Node): ts.Node =>
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isTypeAssertionExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isNonNullExpression(node)
      ? unwrap(node.expression)
      : node;
  const initializer = (node: ts.Node) => {
    const declaration = analysis.symbolAt(node)?.valueDeclaration;
    return declaration && ts.isVariableDeclaration(declaration)
      ? declaration.initializer
      : undefined;
  };
  const tuples = (input: ts.Expression, seen = new Set<ts.Node>()): ts.Expression[][] => {
    const node = unwrap(input) as ts.Expression;
    if (seen.has(node)) return [];
    seen = new Set(seen).add(node);
    if (ts.isConditionalExpression(node))
      return analysis.conditionalValues(node).flatMap((part) => tuples(part, seen));
    const value = initializer(node);
    if (value) return tuples(value, seen);
    if (ts.isArrayLiteralExpression(node)) {
      let alternatives: ts.Expression[][] = [[]];
      for (const element of node.elements) {
        const parts = ts.isSpreadElement(element) ? tuples(element.expression, seen) : [[element]];
        alternatives = alternatives.flatMap((before) => parts.map((part) => [...before, ...part]));
      }
      return alternatives;
    }
    if (ts.isCallExpression(node)) {
      const returns = analysis.returnValues(node);
      if (returns) return returns.flatMap((value) => tuples(value, seen));
    }
    const elements = analysis.tupleElements(node);
    return elements ? [elements] : [];
  };
  const calls = (call: ts.CallExpression): ts.Expression[][] => {
    let alternatives: ts.Expression[][] = [[]];
    for (const argument of call.arguments) {
      const parts = ts.isSpreadElement(argument) ? tuples(argument.expression) : [[argument]];
      alternatives = alternatives.flatMap((before) => parts.map((part) => [...before, ...part]));
    }
    return alternatives;
  };
  type Names = string[] | undefined | null;
  const values = (input: ts.Node | undefined, seen = new Set<ts.Node>()): Names[] => {
    if (!input) return [null];
    const node = unwrap(input);
    if (seen.has(node)) return [undefined];
    seen = new Set(seen).add(node);
    if (ts.isConditionalExpression(node))
      return analysis.conditionalValues(node).flatMap((part) => values(part, seen));
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken
    )
      return values(node.left, seen).flatMap((left) =>
        left === null ? values(node.right, seen) : [left],
      );
    const value = initializer(node);
    if (value) return values(value, seen);
    const bound = analysis.bindingValues(node) ?? analysis.parameterValues(node);
    if (bound) return bound.flatMap((value) => values(value, seen));
    if (ts.isPropertyAccessExpression(node))
      return analysis
        .propertyValues(node.expression, node.name.text)
        .flatMap((value) => values(value, seen));
    if (ts.isElementAccessExpression(node)) {
      const keys = analysis.propertyKeys(node.argumentExpression);
      if (keys.length)
        return keys.flatMap((key) =>
          analysis.propertyValues(node.expression, key).flatMap((value) => values(value, seen)),
        );
    }
    if (ts.isObjectLiteralExpression(node)) {
      let alternatives: Names[] = [[]];
      for (const property of node.properties) {
        let parts: Names[];
        if (ts.isSpreadAssignment(property))
          parts = values(property.expression, seen).map((part) => (part === null ? [] : part));
        else {
          const name = property.name;
          const type =
            name && ts.isComputedPropertyName(name) ? analysis.typeAt(name.expression) : undefined;
          const key = type?.isStringLiteral()
            ? type.value
            : name &&
                (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name))
              ? name.text
              : undefined;
          parts = key === undefined ? [undefined] : [[key]];
        }
        alternatives = alternatives.flatMap((before) =>
          parts.map((part) => (before && part ? [...new Set([...before, ...part])] : undefined)),
        );
      }
      return alternatives;
    }
    if (ts.isCallExpression(node)) {
      const returns = analysis.returnValues(node);
      if (returns) return returns.flatMap((value) => values(value, seen));
    }
    const type = analysis.typeAt(node);
    return (type.isUnion() ? type.types : [type]).flatMap((part): Names[] => {
      if (part.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null)) return [null];
      if (!(part.flags & ts.TypeFlags.Object) || checker.getIndexInfosOfType(part).length)
        return [undefined];
      let alternatives: string[][] = [[]];
      for (const property of checker.getPropertiesOfType(part))
        alternatives = alternatives.flatMap((names) =>
          property.flags & ts.SymbolFlags.Optional
            ? [names, [...names, property.name]]
            : [[...names, property.name]],
        );
      return alternatives;
    });
  };
  return {
    calls,
    values: (input: ts.Node | undefined) =>
      values(input).map((part) => (part === null ? [] : part)),
  };
}
