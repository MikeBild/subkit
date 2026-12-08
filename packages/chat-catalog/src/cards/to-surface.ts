import { SUBKIT_CATALOG_ID } from "../catalog/subkit.ts";
import { type JsonObject, toJsonObject } from "../protocol/json-pointer.ts";
import type {
  AgentMessage,
  CheckRule,
  ComponentEnvelope,
  DynamicValue,
  FunctionCall,
} from "../protocol/schema.ts";
import {
  type AnyCardAction,
  assertNever,
  type Card,
  type CardState,
  type FormField,
  finalRunActs,
  finalRunMain,
} from "./kinds.ts";
import { type CardLabels, finalRunLine } from "./labels.ts";

type Variant = "default" | "primary" | "borderless";

class Tree {
  readonly components: ComponentEnvelope[] = [];

  add(component: ComponentEnvelope): string {
    this.components.push(component);
    return component.id;
  }

  text(id: string, text: DynamicValue, variant: "body" | "caption" = "body"): string {
    return this.add({ id, component: "Text", text, variant });
  }

  button(
    id: string,
    label: string,
    name: AnyCardAction,
    context: Record<string, DynamicValue>,
    variant: Variant = "default",
    checks: CheckRule[] = [],
  ): string {
    this.text(`${id}_label`, label);
    return this.add({
      id,
      component: "Button",
      child: `${id}_label`,
      variant,
      action: { event: { name, context } },
      ...(checks.length > 0 ? { "@checks": checks } : {}),
    });
  }
}

const call = (name: string, args: Record<string, DynamicValue>): FunctionCall => ({
  "@call": name,
  args,
});
const path = (pointer: string) => ({ "@path": pointer });

function fieldChecks(field: FormField, labels: CardLabels): CheckRule[] {
  const value = path(`/inputs/${field.id}`);
  const v = labels.validation;
  const checks: CheckRule[] = [];
  if (field.required) checks.push({ condition: call("required", { value }), message: v.required });
  if (field.kind === "email")
    checks.push({ condition: call("email", { value }), message: v.email });
  if (field.pattern)
    checks.push({
      condition: call("regex", { value, pattern: field.pattern }),
      message: field.patternMessage ?? v.pattern,
    });
  if (field.minLength !== undefined || field.maxLength !== undefined)
    checks.push({
      condition: call("length", {
        value,
        ...(field.minLength === undefined ? {} : { min: field.minLength }),
        ...(field.maxLength === undefined ? {} : { max: field.maxLength }),
      }),
      message: v.length,
    });
  if (field.kind === "number")
    checks.push({
      condition: call("numeric", {
        value,
        ...(field.min === undefined ? {} : { min: field.min }),
        ...(field.max === undefined ? {} : { max: field.max }),
      }),
      message: v.numeric,
    });
  if (field.required) return checks;
  const empty = call("not", { value: call("required", { value }) });
  return checks.map((check) => ({
    ...check,
    condition: call("or", { values: [empty, check.condition] }),
  }));
}

function fieldComponent(tree: Tree, field: FormField, labels: CardLabels): string {
  const id = `field_${field.id}`;
  const value = path(`/inputs/${field.id}`);
  const checks = fieldChecks(field, labels);
  const withChecks = checks.length > 0 ? { "@checks": checks } : {};
  switch (field.kind) {
    case "text":
    case "longText":
    case "email":
    case "number":
      return tree.add({
        id,
        component: "TextField",
        label: field.label,
        value,
        variant:
          field.kind === "longText" ? "longText" : field.kind === "number" ? "number" : "shortText",
        ...(field.placeholder ? { placeholder: field.placeholder } : {}),
        ...withChecks,
      });
    case "date":
      return tree.add({
        id,
        component: "DateTimeInput",
        label: field.label,
        value,
        enableDate: true,
        ...withChecks,
      });
    case "choice":
      return tree.add({
        id,
        component: "ChoicePicker",
        label: field.label,
        variant: "mutuallyExclusive",
        options: (field.options ?? []).map(({ value: v, label }) => ({ value: v, label })),
        value,
        ...withChecks,
      });
    case "checkbox":
      return tree.add({ id, component: "CheckBox", label: field.label, value, ...withChecks });
    default:
      return assertNever(field.kind);
  }
}

function factsList(tree: Tree, id: string, pointer: string): string {
  tree.text(`${id}_label`, path("label"), "caption");
  tree.text(`${id}_value`, path("value"));
  tree.add({
    id: `${id}_item`,
    component: "Row",
    children: [`${id}_label`, `${id}_value`],
    justify: "spaceBetween",
  });
  return tree.add({
    id,
    component: "List",
    children: { componentId: `${id}_item`, path: pointer },
  });
}

function content(
  tree: Tree,
  card: Card,
  labels: CardLabels,
  ctx: Record<string, DynamicValue>,
): {
  children: string[];
  actions: string[];
  data: Record<string, unknown>;
} {
  const a = labels.actions;
  switch (card.kind) {
    case "choice":
      return {
        children: [],
        actions: [
          ...card.options.map((option, index) =>
            tree.button(
              `option_${index}`,
              option.label,
              "choose",
              { ...ctx, value: option.value },
              index === 0 ? "primary" : "default",
            ),
          ),
          tree.button("escape", a[card.escape], card.escape, ctx, "borderless"),
        ],
        data: { inputs: {} },
      };
    case "multi": {
      const selected = path("/inputs/selected");
      return {
        children: [
          tree.add({
            id: "picker",
            component: "ChoicePicker",
            label: card.title,
            variant: "multipleSelection",
            displayStyle: "chips",
            options: card.options.map(({ value, label }) => ({ value, label })),
            value: selected,
            "@checks": [
              {
                condition: call("required", { value: selected }),
                message: labels.validation.required,
              },
            ],
          }),
        ],
        actions: [
          tree.button("submit", a.submit, "submit", { ...ctx, selected }, "primary", [
            {
              condition: call("required", { value: selected }),
              message: labels.validation.required,
            },
          ]),
          tree.button("escape", a.not_now, "not_now", ctx, "borderless"),
        ],
        data: { inputs: { selected: card.selected ?? [] } },
      };
    }
    case "form":
      return {
        children: card.fields.map((field) => fieldComponent(tree, field, labels)),
        actions: [
          tree.button(
            "submit",
            a.submit,
            "submit",
            { ...ctx, values: path("/inputs") },
            "primary",
            card.fields.flatMap((field) => fieldChecks(field, labels)),
          ),
          tree.button("escape", a.not_now, "not_now", ctx, "borderless"),
        ],
        data: { inputs: card.values ?? {} },
      };
    case "final-run": {
      const children = [
        tree.text("summary", card.summary),
        tree.add({ id: "effects", component: "EffectChips", effects: path("/effects") }),
      ];
      if (card.steps)
        children.push(
          tree.add({
            id: "flow",
            component: "FlowDiagram",
            steps: path("/steps"),
            label: labels.flow,
          }),
        );
      children.push(tree.text("phase", path("/phaseLabel"), "caption"));
      const main = finalRunMain(card);
      const acts = finalRunActs(card.phase);
      return {
        children,
        actions: [
          ...(acts && card.canTurnOn ? [tree.button("main", a[main], main, ctx, "primary")] : []),
          ...(acts ? [tree.button("save", a.save, "save", ctx)] : []),
          ...(card.phase === "done"
            ? []
            : [tree.button("escape", a.not_now, "not_now", ctx, "borderless")]),
        ],
        data: {
          effects: card.effects,
          steps: card.steps ?? [],
          phaseLabel: finalRunLine(card, labels),
        },
      };
    }
    case "preview":
      return {
        children: [
          tree.add({
            id: "flow",
            component: "FlowDiagram",
            steps: path("/steps"),
            label: labels.flow,
          }),
          tree.add({ id: "sample", component: "DataTable", table: path("/sample") }),
          tree.text("verdict", path("/verdict/text"), "caption"),
        ],
        actions: [
          tree.button("looks_good", a.looks_good, "looks_good", ctx, "primary"),
          tree.button("escape", a.rephrase, "rephrase", ctx, "borderless"),
        ],
        data: {
          steps: card.steps,
          ...(card.sample ? { sample: card.sample } : {}),
          ...(card.verdict ? { verdict: card.verdict } : {}),
        },
      };
    case "result": {
      const children = [
        tree.text("outcome", path("/outcomeLabel"), "caption"),
        tree.text("summary", card.summary),
        factsList(tree, "facts", "/facts"),
      ];
      if (card.table)
        children.push(tree.add({ id: "table", component: "DataTable", table: path("/table") }));
      if (card.chart)
        children.push(tree.add({ id: "chart", component: "Chart", chart: path("/chart") }));
      if (card.report)
        children.push(
          tree.add({ id: "dashboard", component: "Dashboard", dashboard: path("/report") }),
        );
      if (card.result)
        children.push(tree.add({ id: "result", component: "ResultView", result: path("/result") }));
      if (card.vault)
        children.push(tree.add({ id: "vault", component: "VaultItemView", item: path("/vault") }));
      return {
        children,
        actions:
          card.outcome === "success"
            ? []
            : [tree.button("report", a.report, "report", ctx, "borderless")],
        data: {
          outcomeLabel: labels.outcome[card.outcome],
          facts: card.facts ?? [],
          ...(card.table ? { table: card.table } : {}),
          ...(card.chart ? { chart: card.chart } : {}),
          ...(card.report ? { report: card.report } : {}),
          ...(card.result ? { result: card.result } : {}),
          ...(card.vault ? { vault: card.vault } : {}),
        },
      };
    }
    case "status":
      return {
        children: [
          tree.text("phase", path("/phaseLabel"), "caption"),
          tree.add({
            id: "flow",
            component: "FlowDiagram",
            steps: path("/steps"),
            label: labels.flow,
          }),
        ],
        actions:
          card.phase === "running" ? [tree.button("stop", a.stop, "stop", ctx, "borderless")] : [],
        data: { phaseLabel: labels.phase[card.phase], steps: card.steps },
      };
    case "explain":
      return {
        children: [tree.text("markdown", card.markdown), factsList(tree, "facts", "/facts")],
        actions: [tree.button("ok", a.ok, "ok", ctx)],
        data: { facts: card.facts ?? [] },
      };
    case "secret-once":
      return {
        children: [
          tree.add({
            id: "secret",
            component: "SecretOnce",
            label: card.label,
            value: path("/secret"),
            acknowledge: { event: { name: "ack", context: ctx } },
          }),
        ],
        actions: [],
        data: { secret: card.secret },
      };
    case "support": {
      const problem = path("/inputs/problem");
      return {
        children: [
          tree.text("delivery", path("/deliveryLabel"), "caption"),
          tree.add({
            id: "problem",
            component: "TextField",
            label: card.title,
            value: problem,
            variant: "longText",
            "@checks": [
              {
                condition: call("required", { value: problem }),
                message: labels.validation.required,
              },
            ],
          }),
          tree.text("context_title", labels.context, "caption"),
          factsList(tree, "context", "/context"),
          tree.text("diagnostics", labels.diagnostics, "caption"),
          tree.text("attachments", labels.attachments(card.attachments), "caption"),
          tree.add({
            id: "screenshot",
            component: "CheckBox",
            label: labels.screenshot,
            value: path("/inputs/screenshot"),
          }),
        ],
        actions: [
          tree.button(
            "send",
            a.send,
            "send",
            { ...ctx, problem, screenshot: path("/inputs/screenshot") },
            "primary",
            [
              {
                condition: call("required", { value: problem }),
                message: labels.validation.required,
              },
            ],
          ),
          tree.button("escape", a.not_now, "not_now", ctx, "borderless"),
        ],
        data: {
          deliveryLabel: labels.delivery[card.delivery],
          context: card.context,
          inputs: { problem: card.problem, screenshot: card.screenshot },
        },
      };
    }
    default:
      return assertNever(card);
  }
}

export interface SurfaceParts {
  readonly components: ComponentEnvelope[];
  readonly dataModel: JsonObject;
}

export function cardSurfaceParts(card: Card, labels: CardLabels): SurfaceParts {
  const tree = new Tree();
  const ctx: Record<string, DynamicValue> = { cardId: card.id };
  const { children, actions, data } = content(tree, card, labels, ctx);
  const head = [tree.text("title", card.title)];
  if (card.body) head.push(tree.text("body", card.body));
  const column = [...head, ...children];
  if (actions.length > 0)
    column.push(tree.add({ id: "actions", component: "Row", children: actions, justify: "start" }));
  tree.add({ id: "content", component: "Column", children: column });
  tree.add({ id: "root", component: "Card", child: "content" });
  const dataModel = toJsonObject({
    ...data,
    kind: card.kind,
    state: card.state,
    ...(card.supersededBy ? { supersededBy: card.supersededBy } : {}),
  });
  return { components: [...tree.components].reverse(), dataModel };
}

const sendsDataModel = (card: Card) =>
  card.kind === "form" || card.kind === "support" || card.kind === "multi";

export function cardToSurface(card: Card, labels: CardLabels): AgentMessage {
  const { components, dataModel } = cardSurfaceParts(card, labels);
  return {
    version: "1.0",
    createSurface: {
      surfaceId: card.id,
      catalogId: SUBKIT_CATALOG_ID,
      sendDataModel: sendsDataModel(card),
      components,
      dataModel,
    },
  };
}

export function cardToProgressiveSurface(card: Card, labels: CardLabels): AgentMessage[] {
  const { components, dataModel } = cardSurfaceParts(card, labels);
  const { kind, state, inputs } = dataModel;
  const skeleton: JsonObject = {
    kind: kind ?? null,
    state: state ?? "open",
    ...(inputs === undefined ? {} : { inputs }),
  };
  const rest = Object.entries(dataModel).filter(([key]) => !(key in skeleton));
  return [
    {
      version: "1.0",
      createSurface: {
        surfaceId: card.id,
        catalogId: SUBKIT_CATALOG_ID,
        sendDataModel: sendsDataModel(card),
        dataModel: skeleton,
      },
    },
    { version: "1.0", updateComponents: { surfaceId: card.id, components } },
    ...rest.map(
      ([key, value]): AgentMessage => ({
        version: "1.0",
        updateDataModel: { surfaceId: card.id, path: `/${key}`, value },
      }),
    ),
  ];
}

export function cardStateUpdate(
  cardId: string,
  state: CardState,
  supersededBy?: string,
): AgentMessage[] {
  const messages: AgentMessage[] = [
    { version: "1.0", updateDataModel: { surfaceId: cardId, path: "/state", value: state } },
  ];
  if (supersededBy)
    messages.push({
      version: "1.0",
      updateDataModel: { surfaceId: cardId, path: "/supersededBy", value: supersededBy },
    });
  return messages;
}

export function stepUpdate(
  cardId: string,
  index: number,
  patch: { status?: string; ms?: number },
): AgentMessage[] {
  return Object.entries(patch).map(
    ([key, value]): AgentMessage => ({
      version: "1.0",
      updateDataModel: { surfaceId: cardId, path: `/steps/${index}/${key}`, value },
    }),
  );
}
