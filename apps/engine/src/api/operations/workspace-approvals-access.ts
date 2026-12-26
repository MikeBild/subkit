import type { ResolvedPrincipal } from "../../auth/index.ts";
import { requireBrowserSession } from "./browser-session.ts";
import { isRejection, type Rejection, reject } from "./index.ts";

export function readingAdministrator(
  principal: ResolvedPrincipal | null,
  tenant_id: string,
): ResolvedPrincipal | Rejection {
  if (!principal) return reject.unauthorized();
  if (
    principal.kind !== "user" ||
    !principal.roles.includes("admin") ||
    principal.tenant_id !== tenant_id
  )
    return reject.status(403, "forbidden", "Tenant administrator required");
  return principal;
}

export function applyingAdministrator(
  principal: ResolvedPrincipal | null,
  tenant_id: string,
): ResolvedPrincipal | Rejection {
  if (!principal) return reject.unauthorized();
  const person = requireBrowserSession(
    principal,
    "Workspace approvals require an administrator session",
  );
  if (isRejection(person)) return person;
  return readingAdministrator(person, tenant_id);
}
