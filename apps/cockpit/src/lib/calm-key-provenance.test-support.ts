import ts from "typescript";
import { branchContext } from "./calm-branch-context.test-support";
import { callContexts } from "./calm-call-context.test-support";
import { translatorArguments } from "./calm-translator-arguments.test-support";

export function keyProvenance(program: ts.Program) {
  const checker = program.getTypeChecker();
  const allCalls: ts.CallExpression[] = [];
  const elements: (ts.JsxOpeningElement | ts.JsxSelfClosingElement)[] = [];
  const symbolAt = (node: ts.Node) => {
    const symbol = checker.getSymbolAtLocation(node);
    return symbol && symbol.flags & ts.SymbolFlags.Alias
      ? checker.getAliasedSymbol(symbol)
      : symbol;
  };
  const branches = branchContext(symbolAt);
  const index = (node: ts.Node) => {
    if (ts.isCallExpression(node)) allCalls.push(node);
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) elements.push(node);
    ts.forEachChild(node, index);
  };
  for (const source of program.getSourceFiles())
    if (!source.isDeclarationFile && !source.fileName.includes("node_modules")) index(source);
  const renderIndex = new Map<ts.Declaration, typeof elements>();
  let indexedRenders = false;
  const renderedCalls = (owner: ts.SignatureDeclaration) => {
    if (!indexedRenders) {
      for (const element of elements) {
        const target = symbolAt(element.tagName)?.valueDeclaration;
        const declaration =
          target &&
          ts.isVariableDeclaration(target) &&
          target.initializer &&
          (ts.isArrowFunction(target.initializer) || ts.isFunctionExpression(target.initializer))
            ? target.initializer
            : target;
        if (declaration)
          renderIndex.set(declaration, [...(renderIndex.get(declaration) ?? []), element]);
      }
      indexedRenders = true;
    }
    return renderIndex.get(owner) ?? [];
  };
  const pushes = new Map<ts.Symbol, ts.Expression[]>();
  const callers = (owner: ts.SignatureDeclaration) => contexts.callers(owner);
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
  const projectedTypes = new Map<ts.Node, ts.Type>();
  const typeAt = (node: ts.Node) => projectedTypes.get(node) ?? checker.getTypeAtLocation(node);
  type ArgumentValue = { kind: "key"; key: string } | { kind: "undefined" } | { kind: "unknown" };
  const argumentValue = (type: ts.Type): ArgumentValue =>
    type.flags & ts.TypeFlags.Undefined
      ? { kind: "undefined" }
      : type.isStringLiteral()
        ? { kind: "key", key: type.value }
        : { kind: "unknown" };
  const typeKeys = (node: ts.Node): string[] => {
    const type = typeAt(node);
    const alternatives = type.isUnion() ? type.types : [type];
    return alternatives.every((part) => part.isStringLiteral())
      ? alternatives.map((part) => (part as ts.StringLiteralType).value)
      : [];
  };
  const propertyKeys = (node: ts.Node): string[] => {
    const type = typeAt(node);
    const alternatives = type.isUnion() ? type.types : [type];
    return alternatives.every((part) => part.isStringLiteral() || part.isNumberLiteral())
      ? alternatives.map((part) =>
          String((part as ts.StringLiteralType | ts.NumberLiteralType).value),
        )
      : [];
  };
  const tupleElements = (
    node: ts.Expression,
    seen = new Set<ts.Node>(),
  ): ts.Expression[] | undefined => {
    if (seen.has(node)) return undefined;
    seen = new Set(seen).add(node);
    if (
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isTypeAssertionExpression(node) ||
      ts.isSatisfiesExpression(node) ||
      ts.isNonNullExpression(node)
    )
      return tupleElements(node.expression, seen);
    if (ts.isArrayLiteralExpression(node)) {
      const values: ts.Expression[] = [];
      for (const element of node.elements) {
        if (ts.isSpreadElement(element)) {
          const nested = tupleElements(element.expression, seen);
          if (!nested) return undefined;
          values.push(...nested);
        } else values.push(element);
      }
      return values;
    }
    const target = symbolAt(node)?.valueDeclaration;
    if (target && ts.isVariableDeclaration(target) && target.initializer) {
      const values = tupleElements(target.initializer, seen);
      if (values) return values;
    }
    const type = typeAt(node);
    if (!checker.isTupleType(type)) return undefined;
    const tuple = type as ts.TypeReference;
    if (
      (tuple.target as ts.TupleType).elementFlags.some((flag) => flag !== ts.ElementFlags.Required)
    )
      return undefined;
    return checker.getTypeArguments(tuple).map((elementType) => {
      const value = ts.factory.createIdentifier("tupleValue");
      projectedTypes.set(value, elementType);
      return value;
    });
  };
  const argumentAt = (call: ts.CallExpression, position: number): ts.Expression | undefined => {
    const selected = contexts.argumentsByCall.get(call);
    if (selected) return selected[position];
    let index = 0;
    for (const argument of call.arguments) {
      const values = ts.isSpreadElement(argument) ? tupleElements(argument.expression) : [argument];
      if (!values) return argument;
      if (position < index + values.length) return values[position - index];
      index += values.length;
    }
    return undefined;
  };
  const returnValues = (call: ts.CallExpression): ts.Expression[] | undefined => {
    const target = checker.getResolvedSignature(call)?.declaration;
    if (!target || !("body" in target) || !target.body) return undefined;
    const body = target.body as ts.ConciseBody;
    if (!ts.isBlock(body)) return [body];
    type Completion = { normal: boolean; values: ts.Expression[] };
    const undefinedValue = () => {
      const value = ts.factory.createIdentifier("returnedUndefined");
      projectedTypes.set(value, checker.getUndefinedType());
      return value;
    };
    const completion = (node: ts.Node): Completion => {
      if (ts.isReturnStatement(node))
        return { normal: false, values: [node.expression ?? undefinedValue()] };
      if (ts.isThrowStatement(node)) return { normal: false, values: [] };
      if (ts.isBlock(node)) {
        const result: Completion = { normal: true, values: [] };
        for (const statement of node.statements) {
          if (!result.normal) break;
          const next = completion(statement);
          result.values.push(...next.values);
          result.normal = next.normal;
        }
        return result;
      }
      if (ts.isIfStatement(node)) {
        const yes = completion(node.thenStatement);
        const no = node.elseStatement
          ? completion(node.elseStatement)
          : { normal: true, values: [] };
        return { normal: yes.normal || no.normal, values: [...yes.values, ...no.values] };
      }
      if (ts.isTryStatement(node)) {
        const tried = completion(node.tryBlock);
        const caught = node.catchClause
          ? completion(node.catchClause.block)
          : { normal: false, values: [] };
        const prior = {
          normal: tried.normal || caught.normal,
          values: [...tried.values, ...caught.values],
        };
        if (!node.finallyBlock) return prior;
        const final = completion(node.finallyBlock);
        return {
          normal: prior.normal && final.normal,
          values: [...(final.normal ? prior.values : []), ...final.values],
        };
      }
      const values: ts.Expression[] = [];
      const visit = (child: ts.Node) => {
        if (ts.isReturnStatement(child)) values.push(child.expression ?? undefinedValue());
        else if (!ts.isFunctionLike(child)) ts.forEachChild(child, visit);
      };
      visit(node);
      return { normal: true, values };
    };
    const result = completion(body);
    if (target.flags & ts.NodeFlags.HasImplicitReturn) result.values.push(undefinedValue());
    return result.values;
  };
  const contexts = callContexts(allCalls, { symbolAt, typeAt, returnValues });
  const parameterValues = (node: ts.Node) => contexts.parameters(node, translator.calls);
  const bindingValues = (
    node: ts.Node,
    seen = new Set<ts.Node>(),
  ): (ts.Node | undefined)[] | undefined => {
    const declaration = ts.isBindingElement(node) ? node : symbolAt(node)?.valueDeclaration;
    if (
      !declaration ||
      !ts.isBindingElement(declaration) ||
      declaration.dotDotDotToken ||
      seen.has(declaration)
    )
      return undefined;
    seen = new Set(seen).add(declaration);
    const owner = declaration.parent.parent;
    const sources = ts.isVariableDeclaration(owner)
      ? owner.initializer && [owner.initializer]
      : ts.isBindingElement(owner)
        ? bindingValues(owner, seen)
        : ts.isParameter(owner)
          ? parameterValues(owner)
          : undefined;
    const name = declaration.propertyName ?? declaration.name;
    const keys = ts.isArrayBindingPattern(declaration.parent)
      ? [String(declaration.parent.elements.indexOf(declaration))]
      : ts.isComputedPropertyName(name)
        ? propertyKeys(name.expression)
        : ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)
          ? [name.text]
          : [];
    if (!sources || keys.length !== 1) return undefined;
    const defaulted = (
      value: ts.Node | undefined,
      visited = new Set<ts.Node>(),
    ): (ts.Node | undefined)[] => {
      if (!value || typeAt(value).flags & ts.TypeFlags.Undefined) return [declaration.initializer];
      if (!declaration.initializer || visited.has(value)) return [value];
      visited = new Set(visited).add(value);
      if (ts.isConditionalExpression(value))
        return branches.alternatives(value).flatMap((part) => defaulted(part, visited));
      if (
        ts.isParenthesizedExpression(value) ||
        ts.isAsExpression(value) ||
        ts.isTypeAssertionExpression(value) ||
        ts.isSatisfiesExpression(value) ||
        ts.isNonNullExpression(value)
      )
        return defaulted(value.expression, visited);
      const target = symbolAt(value)?.valueDeclaration;
      if (target && ts.isVariableDeclaration(target) && target.initializer)
        return defaulted(target.initializer, visited);
      return [value];
    };
    return sources.flatMap((source) =>
      (source ? propertyValues(source, keys[0]!, seen) : [undefined]).flatMap((value) =>
        defaulted(value),
      ),
    );
  };
  const propertyValues = (
    node: ts.Node,
    name: string,
    seen = new Set<ts.Node>(),
  ): (ts.Node | undefined)[] => {
    if (seen.has(node)) return [];
    seen = new Set(seen).add(node);
    if (
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isTypeAssertionExpression(node) ||
      ts.isSatisfiesExpression(node) ||
      ts.isNonNullExpression(node)
    )
      return propertyValues(node.expression, name, seen);
    if (ts.isConditionalExpression(node))
      return branches.alternatives(node).flatMap((part) => propertyValues(part, name, seen));
    const declaration = symbolAt(node)?.valueDeclaration;
    if (declaration && ts.isVariableDeclaration(declaration) && declaration.initializer)
      return propertyValues(declaration.initializer, name, seen);
    const bound = bindingValues(node, seen) ?? parameterValues(node);
    if (bound)
      return bound.flatMap((value) => (value ? propertyValues(value, name, seen) : [undefined]));
    if (ts.isCallExpression(node)) {
      const returns = returnValues(node);
      if (returns) return returns.flatMap((value) => propertyValues(value, name, seen));
    }
    const keys = ts.isPropertyAccessExpression(node)
      ? [node.name.text]
      : ts.isElementAccessExpression(node)
        ? propertyKeys(node.argumentExpression)
        : [];
    if (keys.length && (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)))
      return keys.flatMap((key) =>
        propertyValues(node.expression, key, seen).flatMap((value) =>
          value ? propertyValues(value, name, seen) : [undefined],
        ),
      );
    if (ts.isArrayLiteralExpression(node) && /^\d+$/.test(name)) {
      const elements = tupleElements(node);
      if (elements) {
        const value = elements[Number(name)];
        return [value && !ts.isOmittedExpression(value) ? value : undefined];
      }
    }
    if (ts.isObjectLiteralExpression(node)) {
      const values: (ts.Node | undefined)[] = [];
      for (const property of [...node.properties].reverse()) {
        if (ts.isSpreadAssignment(property)) {
          const spread = propertyValues(property.expression, name, seen);
          values.push(...spread.filter((value) => value !== undefined));
          if (!spread.includes(undefined)) return values;
        } else if (
          property.name &&
          (ts.isComputedPropertyName(property.name)
            ? propertyKeys(property.name.expression).length === 1 &&
              propertyKeys(property.name.expression)[0] === name
            : property.name.getText().replace(/["']/g, "") === name)
        ) {
          if (ts.isPropertyAssignment(property)) values.push(property.initializer);
          else if (ts.isShorthandPropertyAssignment(property)) {
            const target = checker.getShorthandAssignmentValueSymbol(property)?.valueDeclaration;
            if (target && ts.isVariableDeclaration(target)) values.push(target.initializer);
            else if (target && ts.isBindingElement(target))
              values.push(...(bindingValues(target, seen) ?? [target.name]));
          }
          return values;
        }
      }
      return [...values, undefined];
    }
    const type = typeAt(node);
    const property = checker.getPropertyOfType(type, name);
    const valueType = property
      ? checker.getTypeOfSymbolAtLocation(property, node)
      : (checker.getIndexTypeOfType(type, ts.IndexKind.String) ??
        (/^\d+$/.test(name) ? checker.getIndexTypeOfType(type, ts.IndexKind.Number) : undefined) ??
        (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown) ? type : undefined));
    if (!valueType) return [undefined];
    const value = ts.factory.createIdentifier("propertyValue");
    projectedTypes.set(value, valueType);
    return property && property.flags & ts.SymbolFlags.Optional ? [value, undefined] : [value];
  };
  const resolve = (node: ts.Node, path: string[] = [], seen = new Set<ts.Node>()): string[] => {
    if (seen.has(node) || ts.isSpreadElement(node)) return [];
    seen = new Set(seen).add(node);
    const next = (value: ts.Node, projection = path) => resolve(value, projection, seen);
    const project = (
      value: ts.Node | undefined,
      keys: string[],
      defaults: ReadonlyMap<number, ts.Expression>,
      visited = new Set<ts.Node>(),
    ): string[] => {
      const fallback = defaults.get(keys.length);
      if (!value) return fallback ? project(fallback, keys, defaults, visited) : [];
      if (visited.has(value)) return [];
      visited = new Set(visited).add(value);
      const valueType = typeAt(value);
      if (
        projectedTypes.has(value) &&
        valueType.isUnion() &&
        valueType.types.some((part) => part.flags & ts.TypeFlags.Undefined)
      )
        return valueType.types.flatMap((part) => {
          const alternative = ts.factory.createIdentifier("argumentAlternative");
          projectedTypes.set(alternative, part);
          return project(alternative, keys, defaults, visited);
        });
      if (
        ts.isBinaryExpression(value) &&
        value.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken
      ) {
        const left = typeAt(value.left);
        const parts = left.isUnion() ? left.types : [left];
        return parts.flatMap((part) => {
          if (part.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined))
            return project(value.right, keys, defaults, visited);
          const alternative = ts.factory.createIdentifier("nonNullishArgument");
          projectedTypes.set(alternative, part);
          return project(alternative, keys, defaults, visited);
        });
      }
      const state = argumentValue(valueType);
      if (state.kind === "undefined")
        return fallback ? project(fallback, keys, defaults, visited) : [];
      if (projectedTypes.has(value) && !keys.length && state.kind === "key") return [state.key];
      if (defaults.size && ts.isConditionalExpression(value))
        return branches
          .alternatives(value)
          .flatMap((part) => project(part, keys, defaults, visited));
      if (
        ts.isParenthesizedExpression(value) ||
        ts.isAsExpression(value) ||
        ts.isTypeAssertionExpression(value) ||
        ts.isNonNullExpression(value) ||
        ts.isSatisfiesExpression(value)
      )
        return project(value.expression, keys, defaults, visited);
      const target = symbolAt(value)?.valueDeclaration;
      if (target && ts.isVariableDeclaration(target) && target.initializer)
        return project(target.initializer, keys, defaults, visited);
      if (defaults.size && ts.isCallExpression(value)) {
        const returns = returnValues(value);
        if (returns) return returns.flatMap((result) => project(result, keys, defaults, visited));
      }
      if (defaults.size && ts.isPropertyAccessExpression(value))
        return project(value.expression, [value.name.text, ...keys], defaults, visited);
      if (defaults.size && ts.isElementAccessExpression(value))
        return propertyKeys(value.argumentExpression).flatMap((key) =>
          project(value.expression, [key, ...keys], defaults, visited),
        );
      if (!keys.length) return next(value, []);
      if (ts.isObjectLiteralExpression(value)) {
        const [name, ...rest] = keys;
        return propertyValues(value, name!).flatMap((property) =>
          project(property, rest, defaults, visited),
        );
      }
      return next(value, keys);
    };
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
      const parts = branches.alternatives(node).map((part) => next(part));
      return parts.every((part) => part.length) ? parts.flat() : [];
    }
    if (ts.isArrayLiteralExpression(node))
      return node.elements.flatMap((item) =>
        next(ts.isSpreadElement(item) ? item.expression : item),
      );
    if (ts.isObjectLiteralExpression(node) && path.length) {
      const [name, ...rest] = path;
      if (name !== "*")
        return propertyValues(node, name!).flatMap((value) => (value ? next(value, rest) : []));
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
      const keys = propertyKeys(node.argumentExpression);
      return (keys.length ? keys : ["*"]).flatMap((key) => next(node.expression, [key, ...path]));
    }
    if (ts.isCallExpression(node)) {
      if (
        ts.isPropertyAccessExpression(node.expression) &&
        ["find", "filter"].includes(node.expression.name.text)
      )
        return next(node.expression.expression);
      const returns = returnValues(node);
      if (returns) return returns.flatMap((value) => next(value));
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
    if (declaration && ts.isBindingElement(declaration)) {
      const projection = [...path];
      const defaults = new Map<number, ts.Expression>();
      let root: ts.Node = declaration;
      while (ts.isBindingElement(root) && ts.isObjectBindingPattern(root.parent)) {
        const name = root.propertyName ?? root.name;
        if (root.dotDotDotToken || !(ts.isIdentifier(name) || ts.isStringLiteral(name))) break;
        if (root.initializer) defaults.set(projection.length, root.initializer);
        projection.unshift(name.text);
        root = root.parent.parent;
      }
      if (ts.isParameter(root) && ts.isFunctionLike(root.parent)) {
        if (root.initializer) defaults.set(projection.length, root.initializer);
        const owner = root.parent;
        const position = owner.parameters.indexOf(root);
        const actual = callers(owner as ts.SignatureDeclaration);
        if (actual.length)
          return actual.flatMap((call) =>
            project(argumentAt(call, position), projection, defaults),
          );
        const renders = renderedCalls(owner as ts.SignatureDeclaration);
        if (position === 0 && renders.length) {
          const [name, ...rest] = projection;
          return renders.flatMap((element) =>
            element.attributes.properties.flatMap((attribute) => {
              if (ts.isJsxSpreadAttribute(attribute))
                return project(attribute.expression, projection, defaults);
              if (attribute.name.getText() !== name || !attribute.initializer) return [];
              const value = ts.isJsxExpression(attribute.initializer)
                ? attribute.initializer.expression
                : attribute.initializer;
              return value ? project(value, rest, defaults) : [];
            }),
          );
        }
        return path.length ? [] : typeKeys(node);
      }
    }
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
            project(
              argumentAt(call, position),
              path,
              declaration.initializer
                ? new Map([[path.length, declaration.initializer]])
                : new Map(),
            ),
          );
      }
    }
    if (path.length) return [];
    if (projectedTypes.has(node)) return typeKeys(node);
    if (declaration && ts.isParameter(declaration)) return typeKeys(node);
    const type = checker.getTypeAtLocation(node);
    return type.isStringLiteral() ? [type.value] : [];
  };
  const translator = translatorArguments(checker, {
    tupleElements,
    typeAt,
    symbolAt,
    returnValues,
    propertyValues,
    bindingValues,
    parameterValues,
    propertyKeys,
    conditionalValues: branches.alternatives,
  });
  return Object.assign((node: ts.Node) => [...new Set(resolve(node))], translator, {
    paired: (key: ts.Node, run: (keys: string[]) => void) => {
      if (!resolve(key).length) return;
      branches.within(() => [...new Set(resolve(key))], run);
    },
    usesParameters: (node: ts.Node | undefined) =>
      contexts.observesParameters(() => translator.values(node)),
    within: (node: ts.Node, run: () => void) => contexts.within(node, translator.calls, run),
  });
}
