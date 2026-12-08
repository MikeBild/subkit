import { describe, expect, test } from "bun:test";
import { requestEgressActor } from "../steps/request/dispatch.ts";
import { egressScope } from "../steps/request/drivers/context.ts";

describe("requestEgressActor", () => {
  test("keeps an absent principal unknown without an actor ID", () => {
    expect(requestEgressActor(undefined)).toEqual({ actor_type: "unknown", actor_id: null });
    expect(requestEgressActor(null)).toEqual({ actor_type: "unknown", actor_id: null });
  });

  test("preserves a trusted UUID user principal", () => {
    expect(
      requestEgressActor({ kind: "user", id: "00000000-0000-4000-8000-000000000001" }),
    ).toEqual({
      actor_type: "user",
      actor_id: "00000000-0000-4000-8000-000000000001",
    });
  });

  test("preserves a trusted UUID system account principal", () => {
    expect(
      requestEgressActor({
        kind: "system_account",
        id: "00000000-0000-4000-8000-000000000002",
      }),
    ).toEqual({
      actor_type: "system_account",
      actor_id: "00000000-0000-4000-8000-000000000002",
    });
  });

  test("keeps an opaque portal owner typed without writing it into a UUID actor column", () => {
    expect(requestEgressActor({ kind: "user", id: "external-crm-contact-42" })).toEqual({
      actor_type: "user",
      actor_id: null,
    });
  });
});

describe("egressScope", () => {
  const tenant = "00000000-0000-4000-8000-0000000000aa";
  const dispatch = (caller: Record<string, unknown>) =>
    ({
      p: {
        ctx: {
          db: {},
          tenant_id: tenant,
          execution_id: "00000000-0000-4000-8000-0000000000bb",
          workflow_id: "00000000-0000-4000-8000-0000000000cc",
          principal: null,
          ...caller,
        },
        step: { id: "fetch" },
      },
    }) as unknown as Parameters<typeof egressScope>[0];

  test("a scheduled run without a principal records connector calls as the engine", () => {
    expect(
      egressScope(dispatch({ caller_context: null, caller_origin: "trusted_system" })),
    ).toMatchObject({ actor_type: "system", actor_id: null });
  });

  test("a queued run started by a person records connector calls as that person", () => {
    const person = "00000000-0000-4000-8000-0000000000dd";
    expect(
      egressScope(
        dispatch({
          caller_context: {
            tenantId: tenant,
            principalId: person,
            principalKind: "user",
            provider: "browser_session",
            productId: null,
          },
          caller_origin: "principal",
        }),
      ),
    ).toMatchObject({ actor_type: "user", actor_id: person });
  });
});
