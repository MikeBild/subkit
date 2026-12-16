import { expect, test } from "bun:test";
import { approvedCall } from "../exploratory/docker-engine-reaches-host-through-host-docker-internal/journey.mjs";

test("Docker fixture grants only its GET, retries after consent and preserves unrelated rules", async () => {
  const unrelated = { class: "read", area: "http", mode: "ask" };
  let rules = [unrelated];
  let revision = 1;
  const writes = [];
  const session = {
    prefix: () => "",
    ok: async () => ({ tenant_id: "tenant", revision, rules }),
    api: async (_path, { body }) => {
      expect(body.expected_tenant_id).toBe("tenant");
      expect(body.revision).toBe(revision);
      expect(body.adopt).toEqual([]);
      writes.push(body.rules);
      rules = body.rules;
      revision++;
      return { status: 200 };
    },
  };
  const calls = [];
  const steps = {
    call: async (key, id, marker) => {
      calls.push([key, id, marker, structuredClone(rules)]);
      return rules.length === 1
        ? { status: 409, body: { code: "approval_required", details: { reason: { class: "egress" } } } }
        : { status: 422, body: { code: "unprocessable_entity", message: "connect ECONNREFUSED host.docker.internal:41002" } };
    },
  };
  const result = await approvedCall(session, steps, "key", "connector", "marker", "http://host.docker.internal:41002", []);
  expect(writes).toEqual([[unrelated, { class: "egress", area: "http", connector_id: "connector",
    operation: "GET http://host.docker.internal:41002/qa/marker/call", mode: "allow" }], [unrelated]]);
  expect(calls).toHaveLength(2);
  expect(calls[0]).toEqual(["key", "connector", "marker", [unrelated]]);
  expect(result.call.result.status).toBe(422);
  expect(result.call.result.body.message).toBe("connect ECONNREFUSED host.docker.internal:41002");
  expect(result.consent.denied_hits).toEqual([]);
  expect(result.consent.cleanup.status).toBe(200);
  expect(rules).toEqual([unrelated]);
});
