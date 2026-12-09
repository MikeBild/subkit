import { readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import ts from "typescript";
import { interpolate } from "./i18n";

const sourceRoot = resolve(import.meta.dir, "..");
const sources = [...new Bun.Glob("**/*.{ts,tsx}").scanSync(sourceRoot)]
  .filter((path) => !/\.(test|test-support|stories)\.|fixtures|(?:^|\/)i18n(?:\/|\.)/.test(path))
  .map((path) => relative(import.meta.dir, resolve(sourceRoot, path)));
const configPath = resolve(sourceRoot, "../tsconfig.json");
const config = ts.readConfigFile(configPath, ts.sys.readFile);
const { options } = ts.parseJsonConfigFileContent(config.config, ts.sys, resolve(sourceRoot, ".."));
const moduleCache = ts.createModuleResolutionCache(sourceRoot, (path) => path, options);
const contextPath = resolve(import.meta.dir, "i18n-context.ts");
const parsedSources = new Map<string, ts.SourceFile>();
function analysisProgram(inputs: Map<string, string>) {
  const host = ts.createCompilerHost(options);
  host.getSourceFile = (name, languageVersion) => {
    const text = inputs.get(name) ?? host.readFile(name);
    if (text === undefined) return undefined;
    const cached = parsedSources.get(name);
    if (cached?.text === text) return cached;
    const source = ts.createSourceFile(name, text, languageVersion, true);
    parsedSources.set(name, source);
    return source;
  };
  return ts.createProgram([...inputs.keys()], options, host);
}

export function substitutionUses(text: string, callerPath = resolve(import.meta.dir, "copy.tsx")) {
  const program = analysisProgram(new Map([[callerPath, text]]));
  return sourceSubstitutionUses(program.getSourceFile(callerPath)!, program.getTypeChecker());
}

function sourceSubstitutionUses(source: ts.SourceFile, checker: ts.TypeChecker) {
  const callerPath = source.fileName;
  const supplied = new Map<string, Record<string, string>[]>();
  type Binding = "namespace" | "hook" | "context" | "translator" | undefined;
  const member = (owner: Binding, name: string | undefined): Binding =>
    owner === "namespace" && name === "useI18n"
      ? "hook"
      : owner === "context" && name === "t"
        ? "translator"
        : undefined;
  const isContextModule = (module: ts.Node) =>
    ts.isImportDeclaration(module) &&
    ts.isStringLiteral(module.moduleSpecifier) &&
    ts.resolveModuleName(module.moduleSpecifier.text, callerPath, options, ts.sys, moduleCache)
      .resolvedModule?.resolvedFileName === contextPath;
  const staticName = (node: ts.Node): string | undefined => {
    const type = checker.getTypeAtLocation(node);
    return type.isStringLiteral() ? type.value : undefined;
  };
  const propertyName = (node: ts.PropertyName): string | undefined =>
    ts.isComputedPropertyName(node)
      ? staticName(node.expression)
      : ts.isIdentifier(node) || ts.isStringLiteral(node)
        ? node.text
        : undefined;
  const binding = (node: ts.Node, seen = new Set<ts.Node>()): Binding => {
    if (seen.has(node)) return undefined;
    seen.add(node);
    if (
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isTypeAssertionExpression(node) ||
      ts.isNonNullExpression(node) ||
      ts.isSatisfiesExpression(node)
    )
      return binding(node.expression, seen);
    if (ts.isCallExpression(node) && binding(node.expression, seen) === "hook") return "context";
    if (ts.isPropertyAccessExpression(node))
      return member(binding(node.expression, seen), node.name.text);
    if (ts.isElementAccessExpression(node))
      return member(binding(node.expression, seen), staticName(node.argumentExpression));
    if (ts.isIdentifier(node)) {
      const symbol = checker.getSymbolAtLocation(node);
      const declaration = symbol?.valueDeclaration ?? symbol?.declarations?.[0];
      if (declaration && ts.isImportSpecifier(declaration)) {
        const imported = declaration.propertyName?.text ?? declaration.name.text;
        const module = declaration.parent.parent.parent;
        if (isContextModule(module)) return member("namespace", imported);
      }
      if (
        declaration &&
        ts.isNamespaceImport(declaration) &&
        isContextModule(declaration.parent.parent)
      )
        return "namespace";
      if (declaration && ts.isVariableDeclaration(declaration) && declaration.initializer)
        return binding(declaration.initializer, seen);
      if (declaration && ts.isBindingElement(declaration)) {
        const variable = declaration.parent.parent;
        if (ts.isVariableDeclaration(variable) && variable.initializer)
          return member(
            binding(variable.initializer, seen),
            declaration.propertyName
              ? propertyName(declaration.propertyName)
              : ts.isIdentifier(declaration.name)
                ? declaration.name.text
                : undefined,
          );
      }
    }
    return undefined;
  };
  const literalKeys = (node: ts.Node, seen = new Set<ts.Node>()): string[] => {
    if (seen.has(node)) return [];
    seen.add(node);
    if (ts.isStringLiteralLike(node)) return [node.text];
    if (ts.isConditionalExpression(node)) {
      const yes = literalKeys(node.whenTrue, new Set(seen));
      const no = literalKeys(node.whenFalse, new Set(seen));
      return yes.length && no.length ? [...yes, ...no] : [];
    }
    if (
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isTypeAssertionExpression(node) ||
      ts.isNonNullExpression(node) ||
      ts.isSatisfiesExpression(node)
    )
      return literalKeys(node.expression, seen);
    let symbol = checker.getSymbolAtLocation(node);
    if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
    const declaration = symbol?.valueDeclaration;
    if (
      declaration &&
      (ts.isVariableDeclaration(declaration) || ts.isPropertyAssignment(declaration)) &&
      declaration.initializer
    )
      return literalKeys(declaration.initializer, seen);
    const type = checker.getTypeAtLocation(node);
    return type.isStringLiteral() ? [type.value] : [];
  };
  const record = (key: ts.Node | undefined, values: ts.Node | undefined) => {
    if (!key) return;
    const alternatives = [...new Set(literalKeys(key))];
    const names =
      values && ts.isObjectLiteralExpression(values)
        ? values.properties.flatMap((property) =>
            property.name && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))
              ? [property.name.text]
              : [],
          )
        : [];
    for (const alternative of alternatives)
      supplied.set(alternative, [
        ...(supplied.get(alternative) ?? []),
        Object.fromEntries(names.map((name) => [name, " "])),
      ]);
  };
  const visit = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      (binding(node.expression) === "translator" ||
        (ts.isIdentifier(node.expression) && node.expression.text === "t"))
    )
      record(node.arguments[0], node.arguments[1]);
    if (ts.isObjectLiteralExpression(node)) {
      const value = (name: string) =>
        node.properties.find(
          (p): p is ts.PropertyAssignment =>
            ts.isPropertyAssignment(p) && p.name.getText(source) === name,
        )?.initializer;
      record(value("key"), value("values"));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return supplied;
}
export function productionSubstitutionUses(
  readSource = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8"),
) {
  const supplied = new Map<string, Record<string, string>[]>();
  const inputs = new Map(sources.map((path) => [resolve(import.meta.dir, path), readSource(path)]));
  const program = analysisProgram(inputs);
  const checker = program.getTypeChecker();
  for (const path of inputs.keys())
    for (const [key, uses] of sourceSubstitutionUses(program.getSourceFile(path)!, checker))
      supplied.set(key, [...(supplied.get(key) ?? []), ...uses]);
  return supplied;
}
const supplied = productionSubstitutionUses();
export function renderedGlossaryText(
  entry: { catalog: string; key: string; text: string },
  uses = supplied,
) {
  return entry.catalog === "cockpit"
    ? (uses.get(entry.key) ?? [{}]).map((values) => interpolate(entry.text, values)).join("\n")
    : entry.text;
}
