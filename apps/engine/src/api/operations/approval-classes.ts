import { z } from "@hono/zod-openapi";

import { AuditAction } from "../../audit/index.ts";
import type { ResolvedPrincipal } from "../../auth/index.ts";
import {
  APPROVAL_CLASSES_POLICY,
  APPROVAL_PROFILES,
  type ApprovalClassModes,
  changeApprovalClasses,
  FIXED_APPROVAL_CLASSES,
  PROFILE_MODES,
  profileOf,
  readApprovalClasses,
  SWITCHABLE_APPROVAL_CLASSES,
} from "../../identity/index.ts";
import { requireBrowserSession } from "./browser-session.ts";
import { defineOperation, isRejection, type Rejection, reject } from "./index.ts";

const path = "/v1/workspace/approval-classes";
const tags = ["settings"];

const Mode = z.enum(["ask", "allow"]);
const Modes = z
  .object(
    Object.fromEntries(SWITCHABLE_APPROVAL_CLASSES.map((id) => [id, Mode])) as {
      [K in (typeof SWITCHABLE_APPROVAL_CLASSES)[number]]: typeof Mode;
    },
  )
  .strict();

const output = z
  .object({
    profile: z
      .enum([...APPROVAL_PROFILES, "custom"])
      .describe(
        "The preset whose modes match the workspace, or custom. quick leaves delete_revoke as it is set.",
      ),
    classes: Modes.describe(
      "Per kind of confirmation: ask, or allow without asking. Applies the same way in chat, AI clients over MCP, Slack, Telegram, Google Chat and task runs.",
    ),
    profiles: z.object(
      Object.fromEntries(APPROVAL_PROFILES.map((id) => [id, Modes])) as {
        [K in (typeof APPROVAL_PROFILES)[number]]: typeof Modes;
      },
    ),
    fixed: z
      .array(z.enum(FIXED_APPROVAL_CLASSES))
      .describe("Kinds that always ask. No setting changes them."),
    policy: z.literal(APPROVAL_CLASSES_POLICY),
  })
  .openapi("WorkspaceApprovalClasses");

const update = z
  .union([
    z.object({ profile: z.enum(APPROVAL_PROFILES) }).strict(),
    z.object({ classes: Modes }).strict(),
  ])
  .openapi("UpdateWorkspaceApprovalClassesBody");

type View = z.infer<typeof output>;

function view(modes: ApprovalClassModes): View {
  return {
    profile: profileOf(modes),
    classes: { ...modes },
    profiles: Object.fromEntries(
      APPROVAL_PROFILES.map((id) => [id, { ...PROFILE_MODES[id] }]),
    ) as View["profiles"],
    fixed: [...FIXED_APPROVAL_CLASSES],
    policy: APPROVAL_CLASSES_POLICY,
  };
}

function administrator(
  principal: ResolvedPrincipal | null,
  tenant_id: string,
): ResolvedPrincipal | Rejection {
  if (!principal) return reject.unauthorized();
  const person = requireBrowserSession(
    principal,
    "Workspace approvals require an administrator session",
  );
  if (isRejection(person)) return person;
  if (!person.roles.includes("admin") || person.tenant_id !== tenant_id)
    return reject.status(403, "forbidden", "Tenant administrator required");
  return person;
}

export const getApprovalClasses = defineOperation<null, View>({
  id: "workspace.approval_classes.get",
  summary: "Read when SubKit asks before acting",
  permission: "rbac:write",
  effect: "read",
  async handler(scope) {
    const person = administrator(scope.principal, scope.tenant_id);
    if (isRejection(person)) return person;
    return view(await readApprovalClasses(scope.db, scope.tenant_id));
  },
  http: {
    method: "get",
    path,
    tags,
    response: output,
    errors: { 403: "Administrator required" },
    toInput: () => null,
    toBody: (v) => v,
  },
});

export const putApprovalClasses = defineOperation<z.infer<typeof update>, View>({
  id: "workspace.approval_classes.put",
  summary: "Choose a preset or set ask or allow per kind of confirmation",
  permission: "rbac:write",
  effect: "write",
  audit: AuditAction.WORKSPACE_APPROVAL_CLASSES_CHANGED,
  async handler(scope, input) {
    const person = administrator(scope.principal, scope.tenant_id);
    if (isRejection(person)) return person;
    const next = "profile" in input ? input.profile : input.classes;
    const changed = await changeApprovalClasses(scope.db, {
      tenant_id: scope.tenant_id,
      next,
      actor_id: person.id,
    });
    return view(changed.modes);
  },
  http: {
    method: "put",
    path,
    tags,
    description:
      "Credentials, and payments, sending and account creation on a device always ask; they are listed in `fixed`. No preset allows `delete_revoke`: careful and standard set it to ask, quick keeps the current value. A person who chose “Always ask” for themselves is still asked. Every skipped approval is audited as `tool_policy.confirmation_skipped` with the kind of confirmation.",
    body: update,
    response: output,
    errors: { 403: "Administrator required" },
    toInput: ({ json }) => json as z.infer<typeof update>,
    toBody: (v) => v,
  },
});
