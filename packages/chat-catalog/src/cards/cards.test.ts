import { describe, expect, test } from "bun:test";
import { en } from "../../../ui/src/i18n/en.ts";
import { catalogDefinition, catalogInstructions } from "../catalog/instructions.ts";
import { SUBKIT_COMPONENTS } from "../catalog/subkit.ts";
import { validateAgentMessage } from "../protocol/parse.ts";
import { applyA2uiMessages, EMPTY_RENDERER_STATE } from "../protocol/surface.ts";
import { CARD_FALLBACK, CHANNELS, COMPONENT_FALLBACK, FALLBACK_LEVELS } from "./fallback.ts";
import { CARD_ACTIONS, CARD_KINDS, type CardOf, CardSchema } from "./kinds.ts";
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
    for (const kind of ["choice", "multi", "form", "final-run", "preview", "support"] as const) {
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
    expect(CardSchema.safeParse({ ...SAMPLE_CARDS["final-run"], unknown: 1 }).success).toBe(false);
  });
});

describe("final-run card", () => {
  const card = SAMPLE_CARDS["final-run"];
  const surface = (overrides: Partial<CardOf<"final-run">>) => {
    const message = cardToSurface({ ...card, ...overrides }, labels);
    if (!("createSurface" in message)) throw new Error("expected createSurface");
    const components = message.createSurface.components ?? [];
    const events = components.flatMap((component) => {
      const action = component.action as { event?: { name?: string } } | undefined;
      return action?.event?.name ? [action.event.name] : [];
    });
    return {
      events: events.sort(),
      data: message.createSurface.dataModel as Record<string, unknown>,
    };
  };

  test("is the only confirmation card, with the final-run choices and a way out", () => {
    expect<readonly string[]>(CARD_KINDS).toContain("final-run");
    expect<readonly string[]>(CARD_KINDS).not.toContain("approve");
    expect(CARD_ACTIONS["final-run"]).toEqual(["run", "turn_on", "save", "not_now"]);
    expect(CardSchema.safeParse({ ...card, kind: "approve", canEnable: true }).success).toBe(false);
  });

  test("offers run, save and not now while ready, and turn on when no run is possible", () => {
    expect(surface({ phase: "ready" }).events).toEqual(["not_now", "run", "save"]);
    expect(surface({ phase: "changed", canRun: false }).events).toEqual([
      "not_now",
      "save",
      "turn_on",
    ]);
    expect(surface({ canRun: false, canTurnOn: false }).events).toEqual(["not_now", "save"]);
  });

  test("locks the choices while it prepares, acts or is done, and names the outcome", () => {
    expect(surface({ phase: "preparing" }).events).toEqual(["not_now"]);
    expect(surface({ phase: "acting" }).data.phaseLabel).toBe(labels.finalRun.phase.acting);
    const done = surface({ phase: "done", outcome: "running", state: "fulfilled" });
    expect(done.events).toEqual([]);
    expect(done.data.phaseLabel).toBe(labels.finalRun.outcome.running);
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

  test("bind every confirmation to the one final-run card", () => {
    const text = catalogInstructions();
    expect(text).not.toContain("`approve`");
    expect(text).toContain("exactly one `final-run` card");
  });

  test("the catalog definition is plain JSON with a schema per component", () => {
    const definition = catalogDefinition();
    expect(JSON.parse(JSON.stringify(definition))).toEqual(definition);
    expect(Object.keys(definition.components as object)).toContain("FlowDiagram");
    expect(Object.keys(definition.functions as object)).toContain("formatCurrency");
  });
});
