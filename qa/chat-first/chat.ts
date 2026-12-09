import type { Locator, Page } from "@playwright/test";
import type { Engine } from "./engine.ts";
import { expect, type Journey } from "./journey.ts";

export const CARD_PROMPT = "please list users from the api";
export const WORKFLOW_SLUG = "list-users";

export interface WorkflowRow {
  readonly id: string;
  readonly slug: string;
  readonly draft_version_id: string | null;
  readonly updated_at: string;
  readonly lifecycle?: string;
}

export interface ConversationDetail {
  readonly conversation: {
    readonly id: string;
    readonly target_workflow_id: string | null;
  };
  readonly resume_summary?: { readonly pending_approval?: { readonly id: string } | null } | null;
  readonly messages: readonly { readonly role: string }[];
}

interface ExecutionRow {
  readonly workflow_id: string | null;
  readonly execution_environment: string;
}

interface CardRow {
  readonly id: string;
  readonly state: string;
  readonly elicitation_id: string | null;
}

export const approveButton = (page: Page): Locator =>
  page.locator('[data-testid$="-approval-approve"], [data-testid$="-approval-run-now"]').last();
export const saveOnlyButton = (page: Page): Locator =>
  page.locator('[data-testid$="-approval-save-only"]').last();
export const approvalCard = (page: Page): Locator =>
  page.locator('[data-testid$="-approval"]').last();
export const composer = (page: Page): Locator => page.getByTestId("chat-composer-input");

export async function savedWorkflows(engine: Engine): Promise<WorkflowRow[]> {
  const listed = await engine.get<{ items: WorkflowRow[] }>("/v1/workflows");
  return listed.items.filter((row) => row.slug === WORKFLOW_SLUG);
}

export async function removeSavedWorkflows(engine: Engine): Promise<void> {
  for (const row of await savedWorkflows(engine)) await engine.delete(`/v1/workflows/${row.id}`);
}

export const conversationOf = (engine: Engine, id: string): Promise<ConversationDetail> =>
  engine.get<ConversationDetail>(`/v1/conversations/${id}`);

export async function pendingApproval(engine: Engine, id: string): Promise<string | null> {
  return (await conversationOf(engine, id)).resume_summary?.pending_approval?.id ?? null;
}

export async function executionsFor(engine: Engine, workflowId: string): Promise<ExecutionRow[]> {
  const listed = await engine.get<{ items: ExecutionRow[] }>("/v1/executions");
  return listed.items.filter((row) => row.workflow_id === workflowId);
}

export const conversationIdOf = (page: Page): string => {
  const match = /\/chat\/([0-9a-f-]{36})/.exec(page.url());
  if (!match?.[1]) throw new Error(`No conversation id in ${page.url()}`);
  return match[1];
};

export async function startCardConversation(page: Page, journey: Journey): Promise<string> {
  await removeSavedWorkflows(journey.admin);
  await journey.step(
    "Open a new chat with the users API as context",
    "The composer is ready for a message",
    async () => {
      await page.goto(`/cockpit/chat/new?connector_id=${journey.fixture.connectorId}`);
      await expect(composer(page)).toBeVisible();
    },
  );
  await journey.step(
    `Send “${CARD_PROMPT}”`,
    "The turn ends with one open card “Workflow-Entwurf speichern” and the engine holds one pending approval",
    async () => {
      await composer(page).fill(CARD_PROMPT);
      await page.getByTestId("chat-composer-submit").click();
      await expect(approveButton(page)).toBeVisible({ timeout: 180_000 });
      const id = conversationIdOf(page);
      await expect.poll(() => pendingApproval(journey.person, id)).not.toBeNull();
      expect(await savedWorkflows(journey.admin)).toHaveLength(0);
      return `Card visible, pending approval held for conversation ${id}, nothing saved yet`;
    },
    {
      baseline: "chat-card-open",
      target: approvalCard,
      mask: (current) => [current.locator('[data-testid$="-approval-deadline"]')],
    },
  );
  return conversationIdOf(page);
}

export async function startFinalCardConversation(
  page: Page,
  journey: Journey,
): Promise<{
  readonly conversationId: string;
  readonly workflowId: string;
  readonly cardId: string;
}> {
  await page.goto("/cockpit/chat/new");
  await page.getByTestId("setup-sample").click();
  await expect(page.getByTestId("setup-sample-result")).toBeVisible();
  const finalRun = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" && response.url().endsWith("/setup-sample/final-run"),
  );
  await page.getByTestId("setup-sample-save").click();
  expect((await finalRun).status()).toBe(201);
  await page.waitForURL(/\/cockpit\/chat\/[0-9a-f-]{36}/, { timeout: 60_000 });
  const conversationId = conversationIdOf(page);
  await expect(approveButton(page)).toBeVisible({ timeout: 60_000 });
  const detail = await conversationOf(journey.person, conversationId);
  if (!detail.conversation.target_workflow_id) throw new Error("Final card has no saved workflow");
  await expect.poll(() => pendingApproval(journey.person, conversationId)).not.toBeNull();
  const approvalId = await pendingApproval(journey.person, conversationId);
  if (!approvalId) throw new Error("Final card approval disappeared before the card readback");
  const cards = await journey.person.get<{ cards: CardRow[] }>(
    `/v1/conversations/${conversationId}/cards`,
  );
  const card = cards.cards.find(
    (current) => current.state === "open" && current.elicitation_id === approvalId,
  );
  if (!card) throw new Error(`No open card matched approval ${approvalId}`);
  return { conversationId, workflowId: detail.conversation.target_workflow_id, cardId: card.id };
}

export async function saveThroughCard(page: Page, journey: Journey, id: string): Promise<void> {
  await journey.step(
    "Choose “Only save” on the card (finalRun.saveOnly)",
    "Exactly one inactive list-users draft is saved and no approval stays pending",
    async () => {
      await saveOnlyButton(page).click();
      await expect.poll(() => savedWorkflows(journey.admin).then((rows) => rows.length)).toBe(1);
      await expect.poll(() => pendingApproval(journey.person, id)).toBeNull();
      return "One list-users workflow saved, pending approval cleared";
    },
  );
}
