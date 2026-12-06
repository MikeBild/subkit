import { describe, expect, test } from "bun:test";
import { en } from "../../../ui/src/i18n/en.ts";
import { catalogDefinition, catalogInstructions } from "../catalog/instructions.ts";
import { SUBKIT_COMPONENTS } from "../catalog/subkit.ts";
import { validateAgentMessage } from "../protocol/parse.ts";
import { applyA2uiMessages, EMPTY_RENDERER_STATE } from "../protocol/surface.ts";
import { CARD_FALLBACK, CHANNELS, COMPONENT_FALLBACK, FALLBACK_LEVELS } from "./fallback.ts";
import { CARD_ACTIONS, CARD_KINDS, CardSchema } from "./kinds.ts";
import { ALL_SAMPLE_CARDS, SAMPLE_CARDS } from "./samples.ts";
import { cardStateUpdate, cardToProgressiveSurface, cardToSurface } from "./to-surface.ts";

const labels = en.catalog;

describe("card kinds", () => {
  test("every kind has a sample, actions with an escape where it decides, and a fallback per channel", () => {
    expect<string[]>([...CARD_KINDS].sort()).toEqual(Object.keys(SAMPLE_CARDS).sort());
    for (const kind of CARD_KINDS) {
      for (const channel of CHANNELS)
        expect(FALLBACK_LEVELS).toContain(CARD_FALLBACK[kind][channel]);
      expect(CARD_FALLBACK[kind].web).toBe("native");
    }
    for (const kind of ["choice", "multi", "form", "approve", "preview", "support"] as const) {
      const actions: readonly string[] = CARD_ACTIONS[kind];
      expect(actions.some((action) => action === "not_now" || action === "rephrase")).toBe(true);
    }
    for (const component of SUBKIT_COMPONENTS)
      expect(COMPONENT_FALLBACK[component.name]).toBeDefined();
  });

  test("samples parse and invalid cards are refused", () => {
    for (const card of ALL_SAMPLE_CARDS) expect(CardSchema.safeParse(card).success).toBe(true);
    expect(
      CardSchema.safeParse({ ...SAMPLE_CARDS.choice, ref: "a-very-long-reference" }).success,
    ).toBe(false);
    expect(CardSchema.safeParse({ ...SAMPLE_CARDS.choice, options: [] }).success).toBe(false);
    expect(CardSchema.safeParse({ ...SAMPLE_CARDS.approve, unknown: 1 }).success).toBe(false);
  });
});

describe("cardToSurface", () => {
  for (const card of ALL_SAMPLE_CARDS) {
    test(`${card.kind} becomes one valid surface keyed by the card id`, () => {
      const message = cardToSurface(card, labels);
      expect(validateAgentMessage(message)).toMatchObject({ ok: true });
      if (!("createSurface" in message)) throw new Error("expected createSurface");
      expect(message.createSurface.surfaceId).toBe(card.id);
      expect(message.createSurface.dataModel).toMatchObject({ state: card.state, kind: card.kind });
      const ids = (message.createSurface.components ?? []).map((component) => component.id);
      expect(ids[0]).toBe("root");
      expect(new Set(ids).size).toBe(ids.length);
    });

    test(`${card.kind} rendered progressively converges to the same surface`, () => {
      const whole = applyA2uiMessages(EMPTY_RENDERER_STATE, [cardToSurface(card, labels)]);
      const progressive = applyA2uiMessages(
        EMPTY_RENDERER_STATE,
        cardToProgressiveSurface(card, labels),
      );
      expect(progressive.errors).toEqual([]);
      for (const message of cardToProgressiveSurface(card, labels))
        expect(validateAgentMessage(message).ok).toBe(true);
      expect(progressive.state.surfaces[card.id]?.dataModel).toEqual(
        whole.state.surfaces[card.id]?.dataModel ?? {},
      );
      expect(progressive.state.surfaces[card.id]?.components).toEqual(
        whole.state.surfaces[card.id]?.components ?? {},
      );
    });
  }

  test("superseding a card writes /state and /supersededBy", () => {
    const card = SAMPLE_CARDS.choice;
    const { state } = applyA2uiMessages(EMPTY_RENDERER_STATE, [
      cardToSurface(card, labels),
      ...cardStateUpdate(card.id, "superseded", "card-choice-0002"),
    ]);
    expect(state.surfaces[card.id]?.dataModel).toMatchObject({
      state: "superseded",
      supersededBy: "card-choice-0002",
    });
  });

  test("form submit carries every field check so the button stays disabled until valid", () => {
    const message = cardToSurface(SAMPLE_CARDS.form, labels);
    if (!("createSurface" in message)) throw new Error("expected createSurface");
    const submit = message.createSurface.components?.find((component) => component.id === "submit");
    expect(submit?.["@checks"]).toHaveLength(5);
    expect(message.createSurface.sendDataModel).toBe(true);
  });
});

describe("catalog instructions", () => {
  test("are generated from the schemas and name every kind and component", () => {
    const text = catalogInstructions();
    for (const kind of CARD_KINDS) expect(text).toContain(`\`${kind}\``);
    for (const component of SUBKIT_COMPONENTS) expect(text).toContain(`\`${component.name}\``);
    expect(text).toContain("subkit.dev/catalog/v1");
  });

  test("the catalog definition is plain JSON with a schema per component", () => {
    const definition = catalogDefinition();
    expect(JSON.parse(JSON.stringify(definition))).toEqual(definition);
    expect(Object.keys(definition.components as object)).toContain("FlowDiagram");
    expect(Object.keys(definition.functions as object)).toContain("formatCurrency");
  });
});
