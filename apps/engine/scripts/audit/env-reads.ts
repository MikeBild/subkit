import ts from "typescript";
import { isTestPath, type RuleHit } from "./rules.ts";

const ENGINE_SRC_PREFIX = "apps/engine/src/";
const CONFIG_LAYER_FILE = `${ENGINE_SRC_PREFIX}env.ts`;
const CONFIG_LAYER_DIR = `${ENGINE_SRC_PREFIX}config/`;

const PROCESS_MODULES: ReadonlySet<string> = new Set(["process", "node:process"]);
const BUN_MODULES: ReadonlySet<string> = new Set(["bun"]);

export function isEnvReadScope(path: string): boolean {
  if (!path.startsWith(ENGINE_SRC_PREFIX) || !/\.tsx?$/.test(path) || path.endsWith(".d.ts")) {
    return false;
  }
  if (path === CONFIG_LAYER_FILE || path.startsWith(CONFIG_LAYER_DIR)) return false;
  return !isTestPath(path);
}

function lineAt(sf: ts.SourceFile, node: ts.Node): number {
  return sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
}

function memberName(node: ts.Node): string | null {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) {
    return node.argumentExpression.text;
  }
  return null;
}

function unwrap(node: ts.Expression): ts.Expression {
  let current = node;
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isNonNullExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isSatisfiesExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

interface ModuleBindings {
  process: Set<string>;
  bun: Set<string>;
}

function bindModule(bindings: ModuleBindings, specifier: string, local: string): void {
  if (PROCESS_MODULES.has(specifier)) bindings.process.add(local);
  if (BUN_MODULES.has(specifier)) bindings.bun.add(local);
}

function isEnvModule(specifier: string): boolean {
  return PROCESS_MODULES.has(specifier) || BUN_MODULES.has(specifier);
}

function collectBindings(sf: ts.SourceFile): ModuleBindings {
  const bindings: ModuleBindings = { process: new Set(["process"]), bun: new Set(["Bun"]) };
  for (const statement of sf.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      const clause = statement.importClause;
      if (!clause || clause.isTypeOnly) continue;
      const specifier = statement.moduleSpecifier.text;
      if (clause.name) bindModule(bindings, specifier, clause.name.text);
      if (clause.namedBindings && ts.isNamespaceImport(clause.namedBindings)) {
        bindModule(bindings, specifier, clause.namedBindings.name.text);
      }
    } else if (
      ts.isImportEqualsDeclaration(statement) &&
      ts.isExternalModuleReference(statement.moduleReference) &&
      ts.isStringLiteral(statement.moduleReference.expression)
    ) {
      bindModule(bindings, statement.moduleReference.expression.text, statement.name.text);
    }
  }
  return bindings;
}

type EnvHost = "process" | "Bun";

function hostOf(node: ts.Expression, bindings: ModuleBindings): EnvHost | null {
  const target = unwrap(node);
  if (ts.isIdentifier(target)) {
    if (bindings.process.has(target.text)) return "process";
    if (bindings.bun.has(target.text)) return "Bun";
    return null;
  }
  if (ts.isCallExpression(target) && ts.isIdentifier(target.expression)) {
    const [arg] = target.arguments;
    if (target.expression.text !== "require" || !arg || !ts.isStringLiteralLike(arg)) return null;
    if (PROCESS_MODULES.has(arg.text)) return "process";
    if (BUN_MODULES.has(arg.text)) return "Bun";
    return null;
  }
  const name = memberName(target);
  if (name === null) return null;
  const owner = unwrap(
    (target as ts.PropertyAccessExpression | ts.ElementAccessExpression).expression,
  );
  if (!ts.isIdentifier(owner) || owner.text !== "globalThis") return null;
  if (name === "process") return "process";
  if (name === "Bun") return "Bun";
  return null;
}

function bindsEnv(pattern: ts.ObjectBindingPattern): boolean {
  return pattern.elements.some((element) => {
    const key = element.propertyName ?? element.name;
    return (ts.isIdentifier(key) || ts.isStringLiteralLike(key)) && key.text === "env";
  });
}

export function envReadHits(sf: ts.SourceFile): RuleHit[] {
  const bindings = collectBindings(sf);
  const hits: RuleHit[] = [];
  const hit = (node: ts.Node, what: string) => hits.push({ line: lineAt(sf, node), what });
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const named = node.importClause?.namedBindings;
      if (
        !node.importClause?.isTypeOnly &&
        isEnvModule(node.moduleSpecifier.text) &&
        named &&
        ts.isNamedImports(named)
      ) {
        for (const element of named.elements) {
          if (!element.isTypeOnly && (element.propertyName ?? element.name).text === "env") {
            hit(element, `env imported from "${node.moduleSpecifier.text}"`);
          }
        }
      }
    } else if (
      ts.isExportDeclaration(node) &&
      !node.isTypeOnly &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      isEnvModule(node.moduleSpecifier.text) &&
      node.exportClause &&
      ts.isNamedExports(node.exportClause)
    ) {
      for (const element of node.exportClause.elements) {
        if (!element.isTypeOnly && (element.propertyName ?? element.name).text === "env") {
          hit(element, `env re-exported from "${node.moduleSpecifier.text}"`);
        }
      }
    } else if (memberName(node) === "env") {
      const host = hostOf(
        (node as ts.PropertyAccessExpression | ts.ElementAccessExpression).expression,
        bindings,
      );
      if (host) hit(node, `${host}.env`);
    } else if (
      ts.isVariableDeclaration(node) &&
      node.initializer &&
      ts.isObjectBindingPattern(node.name) &&
      bindsEnv(node.name)
    ) {
      const host = hostOf(node.initializer, bindings);
      if (host) hit(node, `env destructured from ${host}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return hits;
}

export interface EnvReadHit extends RuleHit {
  path: string;
}

export interface EnvReadCheckResult {
  id: "env_read_locality";
  status: "PASS" | "FAIL";
  message: string;
}

export function evaluateEnvReads(hits: readonly EnvReadHit[]): EnvReadCheckResult {
  if (hits.length === 0) {
    return {
      id: "env_read_locality",
      status: "PASS",
      message:
        "no process environment reads in apps/engine/src outside src/env.ts, src/config/ and test files",
    };
  }
  return {
    id: "env_read_locality",
    status: "FAIL",
    message: `${hits.length} process environment read(s) outside the config layer; read configuration through apps/engine/src/env.ts or a module in apps/engine/src/config/:\n  ${hits.map((hit) => `${hit.path}:${hit.line} ${hit.what}`).join("\n  ")}`,
  };
}
