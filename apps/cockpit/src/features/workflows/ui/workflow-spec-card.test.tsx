import { expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@/components/cockpit/patterns/test-utils";
import type { WorkflowSpec } from "@/features/workflows/model/workflow-spec";
import { SpecFacts, WorkflowSpecCard } from "./workflow-spec-card";

const spec: WorkflowSpec = {
  goal: "Mail the daily digest",
  inputs: [{ name: "day", description: "Day to report" }],
  outputs: [{ name: "digest" }],
  delivery: { channel: "email", destination: "team@example.com" },
  conventions_applied: [],
  evidence: [],
  open_questions: ["Which time zone?"],
  origin: "chat",
};

test("the card shows goal, inputs, outputs, delivery, open questions and origin", () => {
  const html = render(<SpecFacts spec={spec} />, "en");
  expect(html).toContain("Mail the daily digest");
  expect(html).toContain("Day to report");
  expect(html).toContain("digest");
  expect(html).toContain("email · team@example.com");
  expect(html).toContain("Which time zone?");
  expect(html).toContain("Proposed in chat");
});

test("a person's origin is named in German", () => {
  const html = render(<SpecFacts spec={{ ...spec, origin: "person" }} />, "de");
  expect(html).toContain("Von einer Person angegeben");
  expect(html).toContain("Zustellung");
});

test("a missing spec explains that the purpose is not stated yet", () => {
  const html = render(<SpecFacts spec={null} />, "de");
  expect(html).toContain('data-testid="workflow-spec-empty"');
  expect(html).not.toContain("workflow-spec-facts");
});

test("an unknown goal is shown as open", () => {
  expect(render(<SpecFacts spec={{ ...spec, goal: null }} />, "en")).toContain("Goal still open");
});

test("a pending spec shows the card with its facts and action as placeholders", () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  try {
    const html = render(
      <QueryClientProvider client={client}>
        <WorkflowSpecCard workflowId="w1" draftVersionId="v2" canWrite />
      </QueryClientProvider>,
    );
    expect(html).toContain('data-testid="workflow-spec-loading"');
    expect(html).toContain('data-slot="workflow-spec-skeleton"');
    expect(html).toContain("rounded-lg border p-3.5");
    expect(html).not.toContain('data-testid="workflow-spec-empty"');
    expect(html).not.toContain('data-testid="workflow-spec-error"');
  } finally {
    client.clear();
  }
});
