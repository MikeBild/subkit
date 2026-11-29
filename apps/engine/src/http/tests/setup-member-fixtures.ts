import { users } from "../../db/schema/index.ts";
import { issueApiKey } from "../../identity/service.ts";
import { builtinRoleId } from "../../rbac/roles.ts";
import { ctx } from "./memberships-fixtures.ts";

export async function memberKey(
  tenant_id: string,
  label: string,
  role: "member" | "enduser" = "member",
) {
  const [member] = await ctx.db
    .insert(users)
    .values({
      tenant_id,
      email: `${label}@example.test`,
      role_id: await builtinRoleId(ctx.db, role),
    })
    .returning();
  if (!member) throw new Error("member missing");
  const key = await issueApiKey(
    {
      issuer: { kind: "system" },
      tenant_id,
      owner_kind: "user",
      owner_id: member.id,
      actor_id: null,
    },
    ctx.db,
  );
  return {
    member,
    auth: { authorization: `Bearer ${key.plaintext}`, "content-type": "application/json" },
  };
}
