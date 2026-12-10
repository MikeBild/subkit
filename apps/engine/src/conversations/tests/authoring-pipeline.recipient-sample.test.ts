import { describe, expect } from "bun:test";
import { getMockProvider } from "../../llm/mock-provider.ts";
import { authorWorkflowTool } from "../tools/author-workflow.ts";
import { dryRunWorkflowTool } from "../tools/dry-run-workflow.ts";
import { makeCtx, tw, useAuthoringPipelineSetup } from "./authoring-pipeline-fixtures.ts";

useAuthoringPipelineSetup();

describe("inferred recipient samples in authored workflows", () => {
  const PARAMETERIZED_TRANSFORM_DELIVERY_DEF = {
    name: "Droplet report",
    slug: "droplet-report",
    input_schema: {
      type: "object",
      properties: { recipient: { type: "string" } },
      required: ["recipient"],
    },
    steps: [
      {
        id: "compose",
        kind: "transform",
        language: "javascript",
        expression: "return { to: input.input.recipient, subject: 'Droplets' };",
      },
      {
        id: "send",
        kind: "request",
        method: "POST",
        url: "https://api.acme.com/send",
        body: "${steps.compose.data}",
      },
    ],
  };
  const READ_ONLY_RECIPIENT_DEF = {
    name: "Droplet report",
    slug: "droplet-report",
    input_schema: {
      type: "object",
      properties: { recipient: { type: "string" } },
      required: ["recipient"],
    },
    steps: [
      {
        id: "lookup",
        kind: "request",
        method: "GET",
        url: "https://api.acme.com/reports",
        query: { recipient: "${input.recipient}" },
      },
    ],
  };
  const READ_URL_AND_WRITE_DEF = {
    name: "Droplet report",
    slug: "droplet-report",
    input_schema: {
      type: "object",
      properties: { url: { type: "string" } },
      required: ["url"],
    },
    steps: [
      {
        id: "lookup",
        kind: "request",
        method: "GET",
        url: "https://api.acme.com/reports",
        query: { url: "${input.url}" },
      },
      {
        id: "send",
        kind: "request",
        method: "POST",
        url: "https://api.acme.com/send",
        body: { subject: "Droplets" },
      },
    ],
  };
  tw(
    "an inferred destination sample flowing through a transform is omitted before dry run",
    async () => {
      getMockProvider().generateOverrides.generate = () => PARAMETERIZED_TRANSFORM_DELIVERY_DEF;
      const toolCtx = makeCtx();
      const authored = await authorWorkflowTool.execute(toolCtx, {
        goal: "Email the droplet report to a recipient supplied later.",
        input_example: { recipient: "weather-recipient@example.invalid" },
      });
      expect(authored.ok).toBe(true);
      expect(toolCtx._draft.value?.workflow.input_schema_sample).toEqual({});
      const preview = await dryRunWorkflowTool.execute(toolCtx, { input: {} });
      expect((preview.data as { error_code?: string }).error_code).not.toBe(
        "workflow_placeholder_destination",
      );
    },
  );

  tw("a destination sample quoted by the user survives a transform-backed write", async () => {
    getMockProvider().generateOverrides.generate = () => PARAMETERIZED_TRANSFORM_DELIVERY_DEF;
    const toolCtx = makeCtx();
    const authored = await authorWorkflowTool.execute(toolCtx, {
      goal: "Email the droplet report to weather-recipient@example.invalid.",
      input_example: { recipient: "weather-recipient@example.invalid", report_kind: "daily" },
    });
    expect(authored.ok).toBe(true);
    expect(toolCtx._draft.value?.workflow.input_schema_sample).toEqual({
      recipient: "weather-recipient@example.invalid",
      report_kind: "daily",
    });
  });

  tw("a read-only workflow keeps its destination-shaped model sample", async () => {
    getMockProvider().generateOverrides.generate = () => READ_ONLY_RECIPIENT_DEF;
    const toolCtx = makeCtx();
    const authored = await authorWorkflowTool.execute(toolCtx, {
      goal: "Look up a report for a recipient supplied later.",
      input_example: { recipient: "weather-recipient@example.invalid" },
    });
    expect(authored.ok).toBe(true);
    expect(toolCtx._draft.value?.workflow.input_schema_sample).toEqual({
      recipient: "weather-recipient@example.invalid",
    });
  });

  tw("a read URL sample remains when an independent step writes", async () => {
    getMockProvider().generateOverrides.generate = () => READ_URL_AND_WRITE_DEF;
    const toolCtx = makeCtx();
    const authored = await authorWorkflowTool.execute(toolCtx, {
      goal: "Look up a report URL supplied later, then send a report.",
      input_example: { url: "https://example.invalid/report" },
    });
    expect(authored.ok).toBe(true);
    expect(toolCtx._draft.value?.workflow.input_schema_sample).toEqual({
      url: "https://example.invalid/report",
    });
  });
});
