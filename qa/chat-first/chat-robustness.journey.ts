import { supportDe } from "../../apps/cockpit/src/lib/i18n/support.ts";
import { workflowReviewDe } from "../../apps/cockpit/src/lib/i18n/workflow-review.ts";
import {
  approveButton,
  CARD_PROMPT,
  composer,
  conversationIdOf,
  conversationOf,
  executionsFor,
  pendingApproval,
  removeSavedWorkflows,
  savedWorkflows,
  saveOnlyButton,
  saveThroughCard,
  startCardConversation,
  startFinalCardConversation,
} from "./chat.ts";
import { expect, journeyTest } from "./journey.ts";

journeyTest(
  "chat-first-04-typed-yes-answers-open-card",
  "typed “ja” confirms the one open final card",
  async ({ page, journey }) => {
    const { cardId, conversationId, workflowId } = await startFinalCardConversation(page, journey);
    await journey.step(
      "Type “ja” in the composer and send it",
      "The final card is confirmed by the typed reply: its workflow is active, one production run starts, and no decision stays open",
      async () => {
        await composer(page).fill("ja");
        await page.getByTestId("chat-composer-submit").click();
        await expect
          .poll(
            () =>
              journey.admin
                .get<{ items: { id: string; lifecycle: string }[] }>("/v1/workflows")
                .then((rows) => rows.items.find((row) => row.id === workflowId)?.lifecycle),
            {
              timeout: 60_000,
            },
          )
          .toBe("active");
        await expect
          .poll(() => executionsFor(journey.admin, workflowId).then((rows) => rows.length), {
            timeout: 60_000,
          })
          .toBe(1);
        expect((await executionsFor(journey.admin, workflowId))[0]?.execution_environment).toBe(
          "prod",
        );
        await expect.poll(() => pendingApproval(journey.person, conversationId)).toBeNull();
        await expect(approveButton(page)).toBeHidden();
        const closedCard = page.locator(
          `[data-testid="chat-closed-card"][data-card-id="${cardId}"]`,
        );
        await expect(closedCard).toContainText(supportDe["card.typed"].replace("{text}", "ja"));
        await expect(page.getByRole("group", { name: "Einzel-Run" })).toBeVisible();
        return "The originally opened final card shows the typed confirmation; its workflow is active with one production run and no pending decision";
      },
    );
  },
);

journeyTest(
  "chat-first-04-yes-without-open-card-writes-nothing",
  "“ja” without an open card is no confirmation",
  async ({ page, journey }) => {
    const id = await startCardConversation(page, journey);
    await saveThroughCard(page, journey, id);
    const before = await savedWorkflows(journey.admin);
    const messages = (await conversationOf(journey.person, id)).messages.length;
    await journey.step(
      "Type “ja” again after the card is done",
      "The engine answers as a normal turn; nothing is written and no approval is opened",
      async () => {
        await composer(page).fill("ja");
        await page.getByTestId("chat-composer-submit").click();
        await expect
          .poll(() => conversationOf(journey.person, id).then((detail) => detail.messages.length), {
            timeout: 60_000,
          })
          .toBeGreaterThan(messages + 1);
        expect(await savedWorkflows(journey.admin)).toEqual(before);
        expect(await pendingApproval(journey.person, id)).toBeNull();
        return "A reply arrived; the saved workflow and its draft version are unchanged";
      },
    );
  },
);

journeyTest(
  "chat-first-04-double-click-has-one-effect",
  "a double click on the save action has exactly one effect",
  async ({ page, journey }) => {
    const id = await startCardConversation(page, journey);
    const writes: number[] = [];
    page.on("response", (response) => {
      if (response.request().method() === "POST" && /\/workflow-reviews\//.test(response.url()))
        writes.push(response.status());
    });
    await journey.step(
      "Double-click “Only save” on the card",
      "Exactly one list-users draft is saved, no approval stays pending and no error appears",
      async () => {
        await saveOnlyButton(page).dblclick();
        await expect.poll(() => savedWorkflows(journey.admin).then((rows) => rows.length)).toBe(1);
        await expect.poll(() => pendingApproval(journey.person, id)).toBeNull();
        await page.waitForTimeout(2_000);
        expect(await savedWorkflows(journey.admin)).toHaveLength(1);
        expect(writes.filter((status) => status >= 400)).toEqual([]);
        await expect(page.getByText(workflowReviewDe["finalRun.changed"])).toHaveCount(0);
        return `One workflow saved; review writes answered ${writes.join(", ")}`;
      },
    );
  },
);

journeyTest(
  "chat-first-04-reload-mid-turn-resumes-card",
  "a reload in the middle of a turn resumes the card",
  async ({ page, journey }) => {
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
      "Send the request and reload the page while the turn is still running",
      "After the reload the same conversation shows the open card without sending again",
      async () => {
        await composer(page).fill(CARD_PROMPT);
        await page.getByTestId("chat-composer-submit").click();
        await page.waitForURL(/\/chat\/[0-9a-f-]{36}/, { timeout: 60_000 });
        await expect(page.locator('[data-testid^="chat-message-1"]').first()).toBeVisible({
          timeout: 60_000,
        });
        const id = conversationIdOf(page);
        const pendingBefore = await pendingApproval(journey.person, id);
        await page.reload();
        await expect(approveButton(page)).toBeVisible({ timeout: 120_000 });
        await expect.poll(() => pendingApproval(journey.person, id)).not.toBeNull();
        expect(conversationIdOf(page)).toBe(id);
        return `Reloaded ${pendingBefore ? "after" : "before"} the card was created; the card is visible again`;
      },
    );
    await saveThroughCard(page, journey, conversationIdOf(page));
  },
);
