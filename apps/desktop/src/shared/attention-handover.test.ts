import { describe, expect, test } from "bun:test";
import { type AttentionItem, parseAttention, planNotifications } from "./attention.ts";

function items(): AttentionItem[] {
  const parsed = parseAttention({
    schema_version: "attention.v1",
    items: [
      {
        id: "workflow:42",
        class: "stopped",
        severity: "critical",
        kind: "workflow",
        subject: { kind: "workflow", id: "42", name: "Month-end close" },
        reason: "execution_authority_expired",
        actions: [{ verb: "review", href: "/workflows/42", primary: true }],
      },
      {
        id: "connector:7",
        class: "failing",
        severity: "urgent",
        kind: "connector",
        subject: { kind: "connector", id: "7", name: "Google Workspace" },
        reason: "needs_reauth",
        actions: [{ verb: "reauth", href: "/connectors/7", primary: true }],
      },
    ],
  });
  if (!parsed) throw new Error("fixture did not parse");
  return parsed;
}

describe("a handover with a deadline during quiet hours", () => {
  const base = { notifiedIds: [], baselineDone: true, announce: true, hintId: null, muted: true };
  const [first] = items();
  if (!first) throw new Error("fixture incomplete");
  const handover = {
    ...first,
    id: "device_handover:d1",
    class: "decide" as const,
    severity: "urgent" as const,
    reason: "device_handover_waiting",
    since: "2026-11-20T23:00:00.000Z",
    deadline: "2026-11-21T01:00:00.000Z",
  };
  const key = `${handover.id}@${handover.since}`;
  const waiting = [...items(), handover];
  const ids = (list: readonly { id: string }[]) => list.map((item) => item.id);

  for (const delivery of ["held", null] as const)
    test(`is announced alone and once when delivery is ${delivery ?? "local"}`, () => {
      const plan = planNotifications({ ...base, items: waiting, delivery });
      expect(ids(plan.notify)).toEqual([handover.id]);
      const again = planNotifications({
        ...base,
        items: waiting,
        delivery,
        notifiedIds: plan.notifiedIds,
      });
      expect(again.notify).toEqual([]);
    });

  test("comes along with critical items and leaves the rest for later", () => {
    const plan = planNotifications({
      ...base,
      muted: false,
      items: waiting,
      delivery: "critical_only",
    });
    expect(ids(plan.notify)).toEqual(["workflow:42", handover.id]);
    const held = planNotifications({ ...base, items: waiting, delivery: "held" });
    expect(held.notifiedIds).toEqual([key]);
  });

  test("a second handover is announced even when the list never showed the gap", () => {
    const second = { ...handover, since: "2026-11-20T23:00:20.000Z" };
    const plan = planNotifications({
      ...base,
      items: [...items(), second],
      delivery: "held",
      notifiedIds: [key],
    });
    expect(plan.notify).toEqual([second]);
    expect(plan.notifiedIds).toEqual([`${second.id}@${second.since}`]);
  });

  test("stays quiet when the card waits without a deadline", () => {
    for (const delivery of ["held", null] as const) {
      const chat = { ...handover, deadline: null };
      const plan = planNotifications({ ...base, items: [...items(), chat], delivery });
      expect(plan.notify).toEqual([]);
    }
  });

  test("stays quiet while the person paused notifications", () => {
    for (const delivery of ["held", "critical_only", null] as const) {
      const plan = planNotifications({ ...base, items: waiting, delivery, paused: true });
      expect(plan.notify).toEqual([]);
    }
  });
});
