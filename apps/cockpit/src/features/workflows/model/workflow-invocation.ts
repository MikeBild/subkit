import type { components } from "@cli-core/engine-api/openapi";
import type { TranslationKey } from "@/lib/i18n";

export interface WorkflowStartAccess {
  permission: "workflow:run";
  caller: { allowed: boolean; source: string | null; reason: string | null };
  visibility: { rules: boolean };
  rules?: {
    roles: { id: string; name: string }[];
    grants: {
      subject_type: "user" | "system_account" | "group";
      subject_id: string;
      expires_at: string | null;
    }[];
  };
  external: { authentication_required: true; credential_restrictions_apply: true };
  without_approval: "held_preview_only";
}
export type WorkflowInvocation = components["schemas"]["WorkflowInvocation"] & {
  start_access?: WorkflowStartAccess;
};
export type InvocationHook = NonNullable<WorkflowInvocation["hooks"]>[number];
type InvocationSchedule = NonNullable<WorkflowInvocation["schedules"]>[number];

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function isWorkflowInvocation(value: unknown): value is WorkflowInvocation {
  return (
    record(value) &&
    record(value.http) &&
    typeof value.http.path === "string" &&
    record(value.http.body) &&
    record(value.mcp) &&
    record(value.cli) &&
    record(value.input) &&
    record(value.input.sample) &&
    record(value.output) &&
    record(value.authority) &&
    record(value.visibility) &&
    record(value.webhook_input_shape)
  );
}

export function hiddenInvocationLists(
  invocation: Pick<WorkflowInvocation, "visibility">,
): Array<"hooks" | "schedules"> {
  return (["hooks", "schedules"] as const).filter((list) => !invocation.visibility[list]);
}

export function hiddenInvocationKey(
  hidden: ReadonlyArray<"hooks" | "schedules">,
): TranslationKey | null {
  if (hidden.length === 2) return "invocation.hidden.both";
  if (hidden[0] === "hooks") return "invocation.hidden.hooks";
  if (hidden[0] === "schedules") return "invocation.hidden.schedules";
  return null;
}

type CallVerdict = "refused" | "live" | "preview" | "unconfirmed";

export function callVerdict(
  invocation: Pick<WorkflowInvocation, "authority" | "invalid">,
  environment: "dev" | "prod",
  approvedEnvironment: "dev" | "prod" | null,
): CallVerdict {
  if (invocation.invalid) return "refused";
  if (invocation.authority[environment] !== "live_run_allowed") return "preview";
  return approvedEnvironment === environment ? "live" : "unconfirmed";
}

export function liveRunAllowed(invocation: Pick<WorkflowInvocation, "authority">): boolean {
  return (["dev", "prod"] as const).some(
    (environment) => invocation.authority[environment] === "live_run_allowed",
  );
}

export const INVOCATION_MODES = ["schedule", "webhook", "http", "mcp", "cli"] as const;
export type InvocationMode = (typeof INVOCATION_MODES)[number];

export const SNIPPET_LANGUAGES = ["curl", "node", "python"] as const;
export type SnippetLanguage = (typeof SNIPPET_LANGUAGES)[number];

export function invocationModes(
  invocation: Pick<WorkflowInvocation, "visibility">,
): InvocationMode[] {
  return INVOCATION_MODES.filter((mode) => {
    if (mode === "webhook") return invocation.visibility.hooks;
    if (mode === "schedule") return invocation.visibility.schedules;
    return true;
  });
}

export function scheduleRowKey(
  schedule: { cron: string; timezone: string; environment: string },
  index: number,
): string {
  return `${index}:${schedule.environment}:${schedule.cron}:${schedule.timezone}`;
}

const VERIFIER_NAMES: Record<string, string> = {
  standard: "Standard Webhooks",
  github: "GitHub",
  stripe: "Stripe",
  hmac: "HMAC",
};

export function verifierName(verifier: string): string {
  return VERIFIER_NAMES[verifier] ?? verifier;
}

export const HOOK_STATE_KEYS = {
  active: "invocation.hook.state.active",
  held: "invocation.hook.state.held",
  inactive: "invocation.hook.state.inactive",
} satisfies Record<InvocationHook["state"], TranslationKey>;

export function hookBadge(
  state: InvocationHook["state"],
  approved: boolean,
): { state: "active" | "pending" | "inactive"; key: TranslationKey } {
  if (state === "active" && approved) return { state: "active", key: HOOK_STATE_KEYS.active };
  if (state === "active" || state === "held")
    return { state: "pending", key: HOOK_STATE_KEYS.held };
  return { state: "inactive", key: HOOK_STATE_KEYS.inactive };
}

export const SCHEDULE_STATE_KEYS = {
  active: "invocation.schedule.state.active",
  paused: "invocation.schedule.state.paused",
  held: "invocation.schedule.state.held",
  activation_required: "invocation.schedule.state.activationRequired",
} satisfies Record<InvocationSchedule["state"], TranslationKey>;

export function hasFixedInput(input: unknown): boolean {
  if (input === null || input === undefined) return false;
  if (typeof input === "object" && !Array.isArray(input)) return Object.keys(input).length > 0;
  return true;
}
