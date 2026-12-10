import { createRequire } from "node:module";
import { resolve } from "node:path";
import * as React from "react";
import { type ComponentType, createElement } from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { formatDateTime, type TranslationKey, translate, translatePlural } from "./i18n";
import * as context from "./i18n-context";

const configPath = resolve(import.meta.dir, "../../tsconfig.json");
const config = ts.readConfigFile(configPath, ts.sys.readFile);
const { options } = ts.parseJsonConfigFileContent(
  config.config,
  ts.sys,
  resolve(import.meta.dir, "../.."),
);
export const settingsCaller = "../features/settings/mcp-change-approvals.tsx";
export function settingsRuntimeRender(source: string, tenants = ["fixture", "other"]) {
  const renders: { locale: "de" | "en"; tenant: string; html: string }[] = [];
  const uses = new Map<string, Record<string, string>[]>();
  const sites = new Set<number>();
  const active: number[] = [];
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    transformers: {
      before: [
        (context) => (file) => {
          const visit: ts.Visitor = (node) => {
            const visited = ts.visitEachChild(node, visit, context);
            if (!ts.isCallExpression(visited)) return visited;
            return ts.factory.createCallExpression(
              ts.factory.createIdentifier("__calmTranslationCall"),
              undefined,
              [
                ts.factory.createNumericLiteral(node.getStart()),
                ts.factory.createArrowFunction(
                  undefined,
                  undefined,
                  [],
                  undefined,
                  ts.factory.createToken(ts.SyntaxKind.EqualsGreaterThanToken),
                  visited,
                ),
              ],
            );
          };
          return ts.visitEachChild(file, visit, context);
        },
      ],
    },
  }).outputText;
  const exports: { McpChangeApprovals?: ComponentType<{ tenant: string }> } = {};
  const require = createRequire(resolve(import.meta.dir, settingsCaller));
  const dependency = (name: string): unknown => {
    if (name === "react") return React;
    if (name === "react/jsx-runtime") return jsxRuntime;
    if (
      ts.resolveModuleName(name, resolve(import.meta.dir, settingsCaller), options, ts.sys)
        .resolvedModule?.resolvedFileName === resolve(import.meta.dir, "i18n-context.ts")
    )
      return context;
    if (name === "./use-mcp-change-approvals")
      return { useMcpChangeApprovals: () => ({ view: null, loadFailed: true }) };
    const resolved = ts.resolveModuleName(
      name,
      resolve(import.meta.dir, settingsCaller),
      options,
      ts.sys,
    ).resolvedModule?.resolvedFileName;
    return new Proxy(
      {},
      {
        get: (_, property) => {
          if (resolved) return require(resolved)[property];
          throw new Error(`Unexpected failure-path dependency: ${name}/${String(property)}`);
        },
      },
    );
  };
  const invoke = (site: number, call: () => unknown) => {
    active.push(site);
    try {
      return call();
    } finally {
      active.pop();
    }
  };
  new Function("require", "exports", "__calmTranslationCall", compiled)(
    dependency,
    exports,
    invoke,
  );
  if (!exports.McpChangeApprovals) throw new Error("Missing settings component");
  for (const locale of ["de", "en"] as const)
    for (const tenant of tenants) {
      const t = (key: TranslationKey, values: Record<string, string | number> = {}) => {
        const site = active.at(-1);
        if (site !== undefined) sites.add(site);
        const normalized = Object.fromEntries(Object.keys(values).map((name) => [name, " "]));
        const prior = uses.get(key) ?? [];
        if (!prior.some((use) => JSON.stringify(use) === JSON.stringify(normalized)))
          uses.set(key, [...prior, normalized]);
        return translate(locale, key, values);
      };
      const html = renderToStaticMarkup(
        createElement(
          context.I18nContext.Provider,
          {
            value: {
              locale,
              preference: locale,
              setPreference: () => undefined,
              t,
              tn: (key, count, values) => translatePlural(locale, key, count, values),
              dateTime: (date) => formatDateTime(locale, date),
            } satisfies context.I18nValue,
          },
          createElement(exports.McpChangeApprovals, { tenant }),
        ),
      );
      renders.push({ locale, tenant, html });
    }
  return { uses, renders, sites };
}

export function settingsRuntimeUses(source: string, tenants?: string[]) {
  return settingsRuntimeRender(source, tenants).uses;
}
