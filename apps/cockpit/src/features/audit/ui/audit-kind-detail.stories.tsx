import type { components } from "@cli-core/engine-api/openapi";
import type { Decorator, Meta, StoryObj } from "@storybook/react-vite";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, within } from "storybook/test";
import type { Bootstrap } from "@/api/client";
import { SessionContext } from "@/app/session-context";
import { buildNameIndex } from "@/lib/name-index";
import { withI18n } from "@/lib/story-i18n";
import { AuditKindDetail } from "./audit-kind-detail";

type AuditEntry = components["schemas"]["AuditEntry"];

const BASE: AuditEntry = {
  id: "018f4b4a-6d33-7b3a-9c2d-123456789abc",
  ts: "2026-08-10T09:00:00.000Z",
  tenant_id: "018f4b4a-6d33-7b3a-9c2d-123456789abc",
  actor_type: "user",
  actor_id: "018f4b4a-6d33-7b3a-9c2d-aaaaaaaaaaaa",
  api_key_id: null,
  session_id: null,
  recorded_api_key_id: null,
  recorded_session_id: null,
  access_type: null,
  oauth_client_id: null,
  credential_origin: null,
  request_source: null,
  origin_source: null,
  execution_source: null,
  execution_id: null,
  conversation_id: null,
  workflow_id: null,
  changed_fields: [],
  changes: [],
  details: {},
  correlation_id: null,
  action: "settings.changed",
  kind: "change",
  resource_type: "settings",
  resource_id: null,
  resource_name: null,
  task_id: null,
  task_run_id: null,
  result: "success",
  trace_id: "cli-949cacce25ff4379",
  ip: "203.0.113.42",
  user_agent: "SubKit-CLI (macOS)",
  before: null,
  after: null,
  reason: null,
  reason_redacted: false,
  run: null,
  metadata: {},
};

const entry = (patch: Partial<AuditEntry>): AuditEntry => ({ ...BASE, ...patch });

const EXECUTION = "018f4b4a-6d33-7b3a-9c2d-eeeeeeeeeeee";
const WORKFLOW = "018f4b4a-6d33-7b3a-9c2d-ffffffffffff";

function session(permissions: readonly string[]): Bootstrap {
  return {
    principal: {
      id: "22222222-2222-4222-8222-222222222222",
      kind: "user",
      email: "mira@example.com",
      display_name: "Mira",
      role_name: "owner",
      is_owner: true,
      provider: "browser_session",
    },
    tenant: {
      id: "11111111-1111-4111-8111-111111111111",
      slug: "acme",
      display_name: "Acme",
      timezone: "Europe/Berlin",
      language: "de",
      origin: "self_hosted",
      engine_operator: false,
    },
    session: { expires_at: "2026-12-23T10:00:00.000Z", absolute_expires_at: null },
    start_steps: {
      hidden: true,
      connector: true,
      workflow: true,
      run: true,
      people: true,
      client: true,
    },
    ai_access: { configured: true, provider: "anthropic", model: null, own_key: false },
    identity_memberships: false,
    local_sign_in: true,
    permissions: [...permissions],
    csrf_token: "csrf",
    version: "14.9.2",
    oauth_callback_url: null,
    recent_conversations: [],
  };
}

const VERSION = "018f4b4a-6d33-7b3a-9c2d-dddddddddddd";

const withSteps: Decorator = (Story) => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(["run-steps", EXECUTION], {
    items: [
      {
        id: "s1",
        step_key: "fetch",
        kind: "request",
        status: "completed",
        duration_ms: 420,
        request_meta: { connector: { connector_id: "c1" } },
      },
      { id: "s2", step_key: "transform", kind: "transform", status: "completed", duration_ms: 80 },
      {
        id: "s3",
        step_key: "send",
        kind: "request",
        status: "failed",
        duration_ms: 1300,
        request_meta: { connector: { connector_id: "c2" } },
      },
    ],
  });
  client.setQueryData(["workflow", WORKFLOW, "current-definition", VERSION], {
    steps: [
      { id: "fetch", kind: "request", connector_id: "c1", method: "GET" },
      { id: "transform", kind: "transform", expression: "$" },
      { id: "send", kind: "request", connector_id: "c2", method: "POST" },
    ],
  });
  client.setQueryData(
    ["decisions", "names", true, true],
    buildNameIndex(
      [],
      [
        { id: "c1", display_name: "PayPal" },
        { id: "c2", display_name: "Gmail" },
      ],
    ),
  );
  client.setQueryData(["connectors", "lookup"], { items: [] });
  return (
    <SessionContext.Provider value={session(["workflow:read", "connector:read", "audit:read"])}>
      <QueryClientProvider client={client}>
        <Story />
      </QueryClientProvider>
    </SessionContext.Provider>
  );
};

const meta = {
  title: "Features/Audit/KindDetail",
  component: AuditKindDetail,
  decorators: [withI18n, withSteps],
  args: { entry: entry({}), kind: "change" },
} satisfies Meta<typeof AuditKindDetail>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Run: Story = {
  tags: ["visual"],
  args: {
    kind: "run",
    entry: entry({
      action: "execution.completed",
      kind: "run",
      resource_type: "workflow",
      execution_id: EXECUTION,
      workflow_id: null,
      run: {
        execution_id: EXECUTION,
        workflow_id: WORKFLOW,
        workflow_name: "PayPal abgleichen",
        workflow_version_id: VERSION,
        workflow_version: 2,
        trigger: "schedule",
        actor_type: "system",
        actor_id: null,
      },
      details: { execution_environment: "production" },
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const steps = canvas.getByTestId("audit-run-steps");
    await expect(steps).toBeVisible();
    await expect(within(steps).getByText("PayPal")).toBeVisible();
    await expect(within(steps).getByText("Gmail")).toBeVisible();
    await expect(within(steps).getByText("Code")).toBeVisible();
    await expect(within(steps).queryByText("fetch")).toBeNull();
    await expect(within(steps).queryByText("transform")).toBeNull();
    await expect(canvas.getByTestId("audit-jump-run")).toBeVisible();
  },
};

export const Approval: Story = {
  tags: ["visual"],
  args: {
    kind: "approval",
    entry: entry({
      action: "approval.granted",
      kind: "approval",
      resource_type: "workflow",
      details: { effect_class: "read", execution_environment: "test", max_runs: 20 },
    }),
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId("audit-effects")).toBeVisible();
  },
};

export const Change: Story = {
  tags: ["visual"],
  args: {
    kind: "change",
    entry: entry({
      changes: [{ field: "timezone", before: "UTC", after: "Europe/Berlin" }],
    }),
  },
};

export const ErrorEntry: Story = {
  tags: ["visual"],
  args: {
    kind: "error",
    entry: entry({
      action: "connector.credential_rejected",
      kind: "error",
      resource_type: "connector",
      resource_name: "HubSpot",
      result: "error",
    }),
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByTestId("audit-error-tech-technical-toggle"),
    ).toBeVisible();
  },
};
