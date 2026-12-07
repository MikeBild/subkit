import { describe, expect, test } from "bun:test";
import type { Membership } from "@/api/memberships";
import { workspaceOptions } from "./workspace-options";

const words = { owner: "Inhaber", admin: "Admin", member: "Mitglied" };
const membership = (tenant_id: string, extra: Partial<Membership>): Membership =>
  ({ tenant_id, display_name: tenant_id, role: "member", is_owner: false, ...extra }) as Membership;

describe("workspace options", () => {
  test("names each workspace with its role and marks the own one", () => {
    const options = workspaceOptions({
      items: [membership("acme", { role: "admin" }), membership("home", { is_owner: true })],
      current: { id: "acme", name: "acme" },
      words,
    });
    expect(options).toEqual([
      { id: "acme", name: "acme", meta: "Admin", own: false },
      { id: "home", name: "home", meta: "Inhaber", own: true },
    ]);
  });

  test("the current workspace shows while the list loads or is unavailable", () => {
    expect(
      workspaceOptions({ items: undefined, current: { id: "acme", name: "Acme" }, words }),
    ).toEqual([{ id: "acme", name: "Acme" }]);
  });
});
