import { expect, test } from "bun:test";
import { createDeterministicUuidFactory } from "../../test-helpers/determinism/ids.ts";
import { applyGatewayHeaders, GatewayHeaders } from "../ai-gateway-headers.ts";
import { findLeafByPath } from "../walk.ts";

const nextId = createDeterministicUuidFactory(3);

test("gateway metadata is workspace-editable and renders only available context", () => {
  const id = nextId();
  const fields = {
    "x-run": "{workflow}/{run_id}",
    "x-workspace": "{workspace}",
    "x-chargeback": "{user}:{cost_center}",
  };
  expect(GatewayHeaders.safeParse({ [id]: fields }).success).toBe(true);
  expect(findLeafByPath("llm.gateway_headers")).toMatchObject({
    kind: "json",
    meta: { scope: "tenant", runtimeEditable: true },
  });
  const headers = new Headers();
  applyGatewayHeaders(headers, fields, {
    workspace: "team",
    run_id: undefined,
    workflow: undefined,
    user: "member",
    cost_center: "research",
  });
  expect(Object.fromEntries(headers)).toEqual({
    "x-workspace": "team",
    "x-chargeback": "member:research",
  });
});

test("gateway metadata rejects credential headers and unknown placeholders", () => {
  const id = nextId();
  for (const fields of [
    { Authorization: "value" },
    { "x-metadata": "{api_key}" },
    { "x-metadata": "line\nbreak" },
  ])
    expect(GatewayHeaders.safeParse({ [id]: fields }).success).toBe(false);
});
