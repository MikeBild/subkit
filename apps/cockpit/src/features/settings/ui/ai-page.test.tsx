import { describe, expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { AiSetup } from "@/api/ai-setup";
import { SessionContext } from "@/app/session-context";
import { de, render } from "../model/settings-fixtures";

import { AiPage, AiSetupRow } from "./ai-page";
import { ModelCombobox, modelPriceLine, replyCostText } from "./model-combobox";

const OPENAI = "11111111-1111-4111-8111-111111111111";
const ANTHROPIC = "22222222-2222-4222-8222-222222222222";

function setup(overrides: Partial<AiSetup> = {}): AiSetup {
  return {
    connections: [
      {
        id: ANTHROPIC,
        name: "Anthropic",
        kind: "anthropic",
        label: "Anthropic",
        has_key: true,
        status: "ok",
      },
      {
        id: OPENAI,
        name: "OpenAI",
        kind: "openai",
        label: "OpenAI",
        has_key: true,
        status: "key_rejected",
      },
    ],
    models: [
      {
        connection_id: ANTHROPIC,
        model: "claude-sonnet-5-5",
        name: "Claude Sonnet 5.5",
        recommended: true,
        economical: false,
        capable: false,
        price: { input_per_mtok: 2, output_per_mtok: 10, currency: "USD", source: "catalog" },
        typical_reply_cost: 0.012,
      },
      {
        connection_id: ANTHROPIC,
        model: "claude-experimental",
        name: "Claude Experimental",
        recommended: false,
        economical: false,
        capable: false,
        price: null,
        typical_reply_cost: null,
      },
    ],
    selection: {
      primary: { connection_id: ANTHROPIC, model: "claude-sonnet-5-5" },
      fallback: null,
      role_overrides: [],
    },
    budget: null,
    next_step: "ready",
    ...overrides,
  };
}

function withData(data: AiSetup, node: ReactNode, locale: "de" | "en" = "de") {
  const client = new QueryClient();
  client.setQueryData(["ai-setup", "tenant-1"], data);
  client.setQueryData(["admin", "settings", "ai-connections", "tenant-1"], { items: [] });
  const session = { tenant: { id: "tenant-1" }, permissions: [] } as never;
  return render(
    <SessionContext.Provider value={session}>
      <QueryClientProvider client={client}>{node}</QueryClientProvider>
    </SessionContext.Provider>,
    locale,
  ).replaceAll("\u00a0", " ");
}

describe("AI page", () => {
  test("shows providers, the chosen model with its price and the budget in one page", () => {
    const html = withData(
      setup(),
      <AiPage canWrite budget={<p data-testid="budget-slot">budget</p>} advanced={<p>legacy</p>} />,
    );
    expect(html).toContain('data-testid="ai-setup-providers"');
    expect(html).toContain(de("aiSetup.status.key_rejected"));
    expect(html).toContain("Claude Sonnet 5.5");
    expect(html).toContain("ca. 0,01 $ pro Antwort");
    expect(html).toContain("2,00 $ lesen · 10,00 $ schreiben je 1 Mio. Tokens");
    expect(html).toContain('data-testid="ai-setup-fallback"');
    expect(html).toContain('data-testid="budget-slot"');
    expect(html).toContain('data-testid="ai-setup-advanced"');
    expect(html).not.toContain("Laufzeitoptionen");
    expect(html).not.toContain("Modell-ID");
  });

  test("asks for a provider first when nothing is connected", () => {
    const html = withData(
      setup({
        connections: [],
        models: [],
        selection: { primary: null, fallback: null, role_overrides: [] },
        next_step: "connect",
      }),
      <AiPage canWrite />,
    );
    expect(html).toContain(de("aiSetup.providers.empty"));
    expect(html).toContain("Verbinde zuerst einen Anbieter.");
    expect(html).toContain('data-testid="settings-ai-connection-setup"');
    expect(html).not.toContain('data-testid="ai-setup-primary"');
    expect(html).not.toContain('data-testid="ai-setup-fallback"');
  });

  test("points to role assignments when work uses its own model", () => {
    const html = withData(
      setup({
        selection: {
          primary: { connection_id: ANTHROPIC, model: "claude-sonnet-5-5" },
          fallback: null,
          role_overrides: ["background"],
        },
      }),
      <AiPage canWrite={false} />,
      "en",
    );
    expect(html).toContain("Some kinds of work use their own model under “Advanced”.");
    expect(html).not.toContain('data-testid="ai-setup-add-provider"');
  });

  test("summarizes the choice for the setup overview", () => {
    expect(withData(setup(), <AiSetupRow />)).toContain(
      de("aiSetup.row.value", { model: "Claude Sonnet 5.5", provider: "Anthropic" }),
    );
    expect(
      withData(
        setup({ selection: { primary: null, fallback: null, role_overrides: [] } }),
        <AiSetupRow />,
      ),
    ).toContain(de("aiSetup.row.none"));
  });
});

describe("model choice", () => {
  test("formats the cost of a typical reply", () => {
    const plain = (text: string) => text.replaceAll("\u00a0", " ");
    expect(plain(replyCostText(0.0123, "USD", "de"))).toBe("0,01 $");
    expect(plain(replyCostText(0.0042, "USD", "en"))).toBe("$0.005");
    expect(plain(replyCostText(0.25, "EUR", "de"))).toBe("0,25 €");
  });

  test("says when a price is unknown", () => {
    const [, unknown] = setup().models;
    if (!unknown) throw new Error("fixture");
    expect(modelPriceLine(unknown, "de", (key) => key)).toBe("aiSetup.model.unknownPrice");
  });

  test("shows the chosen model and provider on the closed picker", () => {
    const data = setup();
    const html = render(
      <ModelCombobox
        models={data.models}
        connections={data.connections}
        value={data.selection.primary}
        onChange={() => {}}
        testId="picker"
        label="Modell"
      />,
    );
    expect(html).toContain('aria-haspopup="listbox"');
    expect(html).toContain("Claude Sonnet 5.5");
    expect(html).toContain(" · Anthropic");
  });
});
