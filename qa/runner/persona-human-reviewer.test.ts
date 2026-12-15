import { expect, test } from "bun:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

// Execute the existing case's verification step without starting its Docker/browser shell.
const source = readFileSync(new URL("../personas/journeys.mjs", import.meta.url), "utf8");
const start = source.indexOf("      at('verify-limit-and-audit');");
const end = source.indexOf("    } finally {", start);
assert.ok(start >= 0 && end > start);
const verify = source.slice(start, end);
const actions = [
  "workflow.pair_approval_declined",
  "workflow.pair_approval_approved",
  "workflow.authority_granted",
  "execution.completed",
];

async function replay({
  code = "execution_authority_exhausted",
  deliveries = 1,
  missingAction = "",
  wrongActor = false,
  wrongResource = false,
} = {}) {
  const evidence: Record<string, unknown>[] = [];
  const items = actions
    .map((action, index) => ({
      id: `audit-${index}`,
      action,
      resource_id: wrongResource
        ? "unrelated"
        : ["workflow", "workflow", "authority", "execution"][index],
      actor_id: wrongActor ? "requester" : "reviewer",
    }))
    .filter((item) => item.action !== missingAction);
  await runInNewContext(`(async () => { ${verify} })()`, {
    assert,
    at: () => {},
    prove: (value: Record<string, unknown>) => evidence.push(value),
    draft: { workflow_id: "workflow" },
    second: { id: "reviewer" },
    approved: { authority_id: "authority" },
    ran: { execution_id: "execution" },
    review: { workflowId: "workflow", executionId: "execution", authorityId: "authority" },
    run: async (status: number, key: string, authority: string) => {
      assert.deepEqual([status, key, authority], [409, "persona-limit", "authority"]);
      return { code };
    },
    fixtureCount: async () => deliveries,
    http: async (path: string, status: number) => {
      assert.deepEqual([path, status], ["/v1/audit-log?limit=200", 200]);
      return { items };
    },
  });
  return evidence;
}

test("bug #1388: human reviewer accepts the exhausted authority contract and records all audit links", async () => {
  const evidence = await replay();
  expect(evidence[0]).toEqual({
    repeatHttpStatus: 409,
    repeatRefusal: "execution_authority_exhausted",
    afterRefusalCount: 1,
  });
  expect(evidence.filter((entry) => entry.auditAction).map((entry) => entry.auditAction)).toEqual(
    actions,
  );
});

test("human reviewer rejects the retired generic refusal", async () => {
  await expect(replay({ code: "execution_authority_unavailable" })).rejects.toThrow();
});

test("human reviewer rejects an additional delivery", async () => {
  await expect(replay({ deliveries: 2 })).rejects.toThrow();
});

for (const missingAction of actions) {
  test(`human reviewer rejects missing ${missingAction}`, async () => {
    await expect(replay({ missingAction })).rejects.toThrow("Missing projected audit entry");
  });
}

test("human reviewer rejects decisions attributed to the requester", async () => {
  await expect(replay({ wrongActor: true })).rejects.toThrow("Missing projected audit entry");
});

test("human reviewer rejects audit records for unrelated resources", async () => {
  await expect(replay({ wrongResource: true })).rejects.toThrow("Missing projected audit entry");
});
