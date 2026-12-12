import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import type { Bootstrap } from "@/api/client";
import { SessionContext } from "@/app/session-context";
import { StoryHarness, type StorySeed } from "@/app/story-harness";
import { listQueryKey } from "@/lib/use-infinite-list";
import { type AuditEntry, ENTRY } from "../model/audit-samples";
import { AuditTimelinePage } from "./audit-timeline";

const NOW = Date.parse("2026-12-05T10:00:00.000Z");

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

const entry = (index: number, patch: Partial<AuditEntry>): AuditEntry => ({
  ...ENTRY,
  id: `018f4b4a-6d33-7b3a-9c2d-${String(index).padStart(12, "0")}`,
  ts: new Date(NOW - index * 3 * 3_600_000).toISOString(),
  ...patch,
});

const ENTRIES: AuditEntry[] = [
  entry(1, { action: "execution.completed", kind: "run", resource_type: "workflow" }),
  entry(2, {
    action: "approval.granted",
    kind: "approval",
    resource_type: "workflow",
    resource_name: "Contact form",
    details: { effect_class: "read" },
  }),
  entry(3, {
    action: "workflow.updated",
    kind: "change",
    resource_type: "workflow",
    resource_name: "Weekly report",
    changes: [{ field: "schedule", before: "daily", after: "weekly" }],
  }),
  entry(9, {
    action: "connector.credential_rejected",
    kind: "error",
    resource_type: "connector",
    resource_name: "PayPal",
    result: "error",
  }),
];

const FACET = { all: 128, approval: 12, run: 90, change: 14, created: 6, error: 4, access: 2 };

function listSeed(items: readonly AuditEntry[], facets: typeof FACET | null): StorySeed {
  return [
    [
      listQueryKey("/v1/audit-log", {}).slice(0, 3),
      {
        pages: [{ items, next_cursor: null, ...(facets ? { facets: { kind: facets } } : {}) }],
        pageParams: [null],
      },
    ],
  ];
}

function seed(items: readonly AuditEntry[]): StorySeed {
  return [
    ...items.map((item): readonly [readonly unknown[], unknown] => [
      ["audit-entry", item.id],
      item,
    ]),
  ];
}

const meta = {
  title: "Features/Audit/AuditTimelinePage",
  component: AuditTimelinePage,
  args: {},
  parameters: {
    entries: ENTRIES,
    facets: FACET as typeof FACET | null,
    permissions: ["audit:read"],
  },
  render: (_args, context) => {
    const { entries, facets, permissions } = context.parameters as {
      entries: readonly AuditEntry[];
      facets: typeof FACET | null;
      permissions: readonly string[];
    };
    return (
      <SessionContext.Provider value={session(permissions)}>
        <StoryHarness
          locale={context.globals.locale === "en" ? "en" : "de"}
          seed={seed(entries)}
          prefixSeed={listSeed(entries, facets)}
        >
          {() => <AuditTimelinePage />}
        </StoryHarness>
      </SessionContext.Provider>
    );
  },
} satisfies Meta<typeof AuditTimelinePage>;

export default meta;
type Story = StoryObj<typeof meta>;

function chips(canvasElement: HTMLElement): HTMLElement {
  const found = canvasElement.querySelector<HTMLElement>('[data-slot="filter-chips"]');
  if (!found) throw new Error("filter chips missing");
  return found;
}

export const ByDay: Story = {
  tags: ["visual"],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const events = await canvas.findAllByTestId("audit-timeline-event");
    await expect(events).toHaveLength(ENTRIES.length);
    await expect(within(chips(canvasElement)).getByText("128")).toBeVisible();
  },
};

export const LoadedCountsWithoutFacet: Story = {
  tags: ["visual"],
  parameters: { facets: null },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findAllByTestId("audit-timeline-event");
    await expect(within(chips(canvasElement)).getByText(String(ENTRIES.length))).toBeVisible();
  },
};

export const OpenWithKeyboard: Story = {
  tags: ["visual"],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const [first] = await canvas.findAllByTestId("audit-timeline-entry-open");
    first?.focus();
    await userEvent.keyboard("{Enter}");
    await expect(first).toHaveAttribute("aria-expanded", "true");
    await expect(await canvas.findByTestId("audit-entry-details")).toBeVisible();
    await userEvent.keyboard("{Enter}");
    await expect(first).toHaveAttribute("aria-expanded", "false");
  },
};

export const Empty: Story = {
  tags: ["visual"],
  parameters: {
    entries: [],
    facets: { ...FACET, all: 0, approval: 0, run: 0, change: 0, created: 0, error: 0, access: 0 },
  },
};

export const Forbidden: Story = {
  tags: ["visual"],
  parameters: { permissions: [] },
};
