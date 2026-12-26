import { and, eq, inArray, notInArray, or, type SQL, sql } from "drizzle-orm";
import {
  conversations,
  conversationToolCalls,
  deviceRunners,
  events,
  tasks,
} from "../db/schema/index.ts";
import {
  type OutboxChannel,
  RESOURCE_CHANGE_TYPES,
  type ResourceChangeType,
} from "../pubsub/index.ts";

interface StreamFamily {
  permission: string | null;
  channel: OutboxChannel;
  types?: readonly string[];
  owner_scoped?: "task" | "device" | "confirmation" | "person";
}

export interface CockpitStreamViewer {
  task_owner_id: string | null;
  viewer_id?: string | null;
}

const RESOURCE_TYPES_BY_PERMISSION = {
  workflow: RESOURCE_CHANGE_TYPES.filter((type) => type.startsWith("workflow.authority_")),
  schedule: RESOURCE_CHANGE_TYPES.filter((type) => type === "workflow.automation_changed"),
  connector: RESOURCE_CHANGE_TYPES.filter((type) => type.startsWith("connector.")),
  task: RESOURCE_CHANGE_TYPES.filter(
    (type) => type.startsWith("task.") || type.startsWith("task_run."),
  ),
  device: RESOURCE_CHANGE_TYPES.filter((type) => type.startsWith("device.")),
  execution: RESOURCE_CHANGE_TYPES.filter((type) => type.startsWith("execution.")),
  confirmation: RESOURCE_CHANGE_TYPES.filter((type) => type.startsWith("local.")),
  person: RESOURCE_CHANGE_TYPES.filter((type) => type.startsWith("attention.")),
};

const LIST_CHANGE_FAMILIES = [
  { permission: "knowledge:read", type: "knowledge_source.changed" },
  { permission: "file:read", type: "file.changed" },
  { permission: "intake:read", type: "intake.item_changed" },
  { permission: "identity:read", type: "identity.changed" },
  { permission: "rbac:read", type: "rbac.changed" },
  { permission: "api_key:read", type: "api_key.changed" },
  { permission: "settings:read", type: "settings.changed" },
  { permission: "rbac:read", type: "approval_rules.changed" },
] as const satisfies readonly { permission: string; type: ResourceChangeType }[];

export const COCKPIT_STREAM_FAMILIES: readonly StreamFamily[] = [
  { permission: "execution:read", channel: "execution.status" },
  { permission: "workflow:read", channel: "workflow.lifecycle" },
  { permission: "skill:read", channel: "skill.lifecycle" },
  { permission: "connector:read", channel: "connector.oauth" },
  {
    permission: "workflow:read",
    channel: "notification.emitted",
    types: ["patch.proposed", "patch.applied"],
  },
  {
    permission: "connector:read",
    channel: "notification.emitted",
    types: ["connector.health_changed", "connector.auth_failed"],
  },
  {
    permission: "workflow:read",
    channel: "resource.lifecycle",
    types: RESOURCE_TYPES_BY_PERMISSION.workflow,
  },
  {
    permission: "schedule:read",
    channel: "resource.lifecycle",
    types: RESOURCE_TYPES_BY_PERMISSION.schedule,
  },
  {
    permission: "connector:read",
    channel: "resource.lifecycle",
    types: RESOURCE_TYPES_BY_PERMISSION.connector,
  },
  {
    permission: "task:read",
    channel: "resource.lifecycle",
    types: RESOURCE_TYPES_BY_PERMISSION.task,
    owner_scoped: "task",
  },
  {
    permission: "device:read",
    channel: "resource.lifecycle",
    types: RESOURCE_TYPES_BY_PERMISSION.device,
    owner_scoped: "device",
  },
  {
    permission: "execution:read",
    channel: "resource.lifecycle",
    types: RESOURCE_TYPES_BY_PERMISSION.execution,
  },
  {
    permission: "local:confirm",
    channel: "resource.lifecycle",
    types: RESOURCE_TYPES_BY_PERMISSION.confirmation,
    owner_scoped: "confirmation",
  },
  {
    permission: null,
    channel: "resource.lifecycle",
    types: RESOURCE_TYPES_BY_PERMISSION.person,
    owner_scoped: "person",
  },
  ...LIST_CHANGE_FAMILIES.map(({ permission, type }) => ({
    permission,
    channel: "resource.lifecycle" as const,
    types: [type],
  })),
  { permission: "audit:read", channel: "resource.lifecycle" },
];

const COCKPIT_STREAM_ID_KEYS = [
  "execution_id",
  "workflow_id",
  "workflow_version_id",
  "connector_id",
  "patch_candidate_id",
  "skill_id",
  "schedule_id",
  "hook_id",
  "authority_id",
  "knowledge_source_id",
  "intake_item_id",
  "task_id",
  "task_run_id",
  "task_grant_id",
  "device_id",
  "command_id",
  "confirmation_id",
  "conversation_id",
] as const;

type CockpitStreamIdKey = (typeof COCKPIT_STREAM_ID_KEYS)[number];

const ID_SHAPE = /^[A-Za-z0-9_-]{1,64}$/;

export function projectCockpitPayload(payload: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return out;
  const record = payload as Record<string, unknown>;
  for (const key of COCKPIT_STREAM_ID_KEYS) {
    const value = record[key];
    if (typeof value === "string" && ID_SHAPE.test(value)) out[key] = value;
  }
  return out;
}

type AttentionSubject = {
  subject: "connector" | "workflow" | "task" | "device" | "device_handover";
  key: CockpitStreamIdKey;
};

const CONNECTOR_SUBJECT: AttentionSubject = { subject: "connector", key: "connector_id" };
const WORKFLOW_SUBJECT: AttentionSubject = { subject: "workflow", key: "workflow_id" };
const TASK_SUBJECT: AttentionSubject = { subject: "task", key: "task_id" };
const DEVICE_SUBJECT: AttentionSubject = { subject: "device", key: "device_id" };
const HANDOVER_SUBJECT: AttentionSubject = { subject: "device_handover", key: "device_id" };

const WORKFLOW_ATTENTION_EVENTS = new Set(["workflow.automation_changed", "execution.failed"]);

export function cockpitAttentionSubject(type: string): AttentionSubject | null {
  if (type.startsWith("connector.")) return CONNECTOR_SUBJECT;
  if (WORKFLOW_ATTENTION_EVENTS.has(type) || type.startsWith("patch.")) return WORKFLOW_SUBJECT;
  if (type.startsWith("task.") || type.startsWith("task_run.")) return TASK_SUBJECT;
  if (type === "device.online" || type === "device.offline") return DEVICE_SUBJECT;
  if (type === "device.handover_waiting") return HANDOVER_SUBJECT;
  return null;
}

const ATTENTION_NEUTRAL_EVENT =
  /^(?:execution\.(?:queued|started|running|abort_requested|step\.)|device\.command$)/;

export function cockpitEventTouchesAttention(type: string): boolean {
  return !ATTENTION_NEUTRAL_EVENT.test(type);
}

const SIGN_IN_FINISHED = "connector.oauth.signin_finished";
const SIGN_IN_OUTCOMES = new Set(["succeeded", "failed"]);
const SIGN_IN_REASONS = new Set(["provider_error", "missing_code", "token_exchange_failed"]);

function projectSignInOutcome(payload: unknown): Record<string, string> {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return {};
  const { outcome, reason } = payload as Record<string, unknown>;
  if (typeof outcome !== "string" || !SIGN_IN_OUTCOMES.has(outcome)) return {};
  return typeof reason === "string" && SIGN_IN_REASONS.has(reason)
    ? { outcome, reason }
    : { outcome };
}

export function projectCockpitEvent(row: {
  type: string;
  payload: unknown;
}): Record<string, string> {
  const out = {
    ...projectCockpitPayload(row.payload),
    ...(row.type === SIGN_IN_FINISHED ? projectSignInOutcome(row.payload) : {}),
  };
  const target = cockpitAttentionSubject(row.type);
  const subjectId = target ? out[target.key] : undefined;
  if (target && subjectId) out.attention_id = `${target.subject}:${subjectId}`;
  return out;
}

function ownTaskEvent(owner_id: string): SQL {
  return sql`exists (select 1 from ${tasks} where ${tasks.tenant_id} = ${events.tenant_id} and ${tasks.id}::text = ${events.payload} ->> 'task_id' and ${tasks.owner_id} = ${owner_id}::uuid)`;
}

const OWNER_SCOPED_TYPES = [
  ...RESOURCE_TYPES_BY_PERMISSION.task,
  ...RESOURCE_TYPES_BY_PERMISSION.device,
];

function ownDeviceEvent(owner_id: string): SQL {
  return sql`exists (select 1 from ${deviceRunners} where ${deviceRunners.tenant_id} = ${events.tenant_id} and ${deviceRunners.id}::text = ${events.payload} ->> 'device_id' and ${deviceRunners.owner_user_id} = ${owner_id}::uuid)`;
}

function ownConfirmationEvent(viewer_id: string): SQL {
  return sql`exists (select 1 from ${conversationToolCalls} join ${conversations} on ${conversations.tenant_id} = ${conversationToolCalls.tenant_id} and ${conversations.id} = ${conversationToolCalls.conversation_id} where ${conversationToolCalls.tenant_id} = ${events.tenant_id} and ${conversationToolCalls.id}::text = ${events.payload} ->> 'confirmation_id' and ${conversations.owner_id} = ${viewer_id}::uuid)`;
}

const CONFIRMATION_TYPES = RESOURCE_TYPES_BY_PERMISSION.confirmation;

const PERSON_TYPES = RESOURCE_TYPES_BY_PERMISSION.person;
const VIEWER_SCOPED_TYPES = [...CONFIRMATION_TYPES, ...PERSON_TYPES];

function personCond(viewer: CockpitStreamViewer | undefined): SQL {
  const viewer_id = viewer?.viewer_id ?? null;
  return viewer_id === null
    ? sql`false`
    : sql`coalesce(${events.payload} ->> 'user_id', ${viewer_id}) = ${viewer_id}`;
}

function confirmationCond(viewer: CockpitStreamViewer | undefined): SQL {
  const viewer_id = viewer?.viewer_id ?? null;
  return viewer_id === null ? sql`false` : ownConfirmationEvent(viewer_id);
}

function familyCond(family: StreamFamily, viewer: CockpitStreamViewer | undefined) {
  const channel = eq(events.channel, family.channel);
  const owner = viewer?.task_owner_id ?? null;
  if (family.owner_scoped === "confirmation")
    return and(channel, inArray(events.type, [...(family.types ?? [])]), confirmationCond(viewer));
  if (family.owner_scoped === "person")
    return and(channel, inArray(events.type, [...PERSON_TYPES]), personCond(viewer));
  if (family.types) {
    const own =
      owner === null
        ? []
        : [family.owner_scoped === "device" ? ownDeviceEvent(owner) : ownTaskEvent(owner)];
    return and(channel, inArray(events.type, [...family.types]), ...own);
  }
  if (family.channel !== "resource.lifecycle") return channel;
  const viewerScoped = or(
    and(inArray(events.type, [...CONFIRMATION_TYPES]), confirmationCond(viewer)),
    and(inArray(events.type, [...PERSON_TYPES]), personCond(viewer)),
  );
  if (viewer?.task_owner_id === null)
    return and(channel, or(notInArray(events.type, VIEWER_SCOPED_TYPES), viewerScoped));
  const own =
    owner === null
      ? []
      : [
          and(
            notInArray(events.type, VIEWER_SCOPED_TYPES),
            or(ownTaskEvent(owner), ownDeviceEvent(owner)),
          ),
        ];
  return and(
    channel,
    or(
      notInArray(events.type, [...OWNER_SCOPED_TYPES, ...VIEWER_SCOPED_TYPES]),
      ...own,
      viewerScoped,
    ),
  );
}

export function cockpitStreamConds(
  tenant_id: string,
  permissions: ReadonlySet<string>,
  viewer?: CockpitStreamViewer,
): SQL[] | null {
  const admitted = COCKPIT_STREAM_FAMILIES.filter(
    (family) =>
      (family.permission === null || permissions.has(family.permission)) &&
      (!family.owner_scoped || viewer) &&
      ((family.owner_scoped !== "confirmation" && family.owner_scoped !== "person") ||
        Boolean(viewer?.viewer_id)),
  ).map((family) =>
    family.owner_scoped
      ? familyCond(family, viewer)
      : familyCond(family, family.types ? undefined : viewer),
  );
  if (admitted.length === 0) return null;
  const families = or(...admitted);
  return families ? [eq(events.tenant_id, tenant_id), families] : null;
}

export function cockpitStreamFallbackConds(tenant_id: string): SQL[] {
  return [eq(events.tenant_id, tenant_id), eq(events.channel, "__none__")];
}
