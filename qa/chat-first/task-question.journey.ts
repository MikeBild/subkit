import { composer, conversationIdOf } from "./chat.ts";
import type { Engine } from "./engine.ts";
import { expect, journeyTest } from "./journey.ts";

const TASK_PROMPT = "please save a task that plans the delivery route";
const NORTH = "task-answer-choice-option-north";

interface TaskRow {
  readonly id: string;
  readonly source_conversation_id: string | null;
}

interface RunRow {
  readonly id: string;
  readonly state: string;
  readonly waiting_reason: string | null;
  readonly conversation_id: string;
}

const tasksFrom = (engine: Engine, conversationId: string): Promise<TaskRow[]> =>
  engine
    .get<{ items: TaskRow[] }>(`/v1/tasks?source_conversation_id=${conversationId}`)
    .then((listed) => listed.items);

const runsOf = (engine: Engine, taskId: string): Promise<RunRow[]> =>
  engine.get<{ items: RunRow[] }>(`/v1/tasks/${taskId}/runs`).then((listed) => listed.items);

journeyTest(
  "chat-first-20-task-question-answered-in-source-chat",
  "a task asks and the person answers in the chat that created it",
  async ({ page, journey }) => {
    let sourceId = "";
    let taskId = "";
    await journey.step(
      `Send “${TASK_PROMPT}” and confirm the save if SubKit asks`,
      "One task is saved and its chip stands under the answer",
      async () => {
        await page.goto("/cockpit/chat/new");
        await composer(page).fill(TASK_PROMPT);
        await page.getByTestId("chat-composer-submit").click();
        await page.waitForURL(/\/cockpit\/chat\/[0-9a-f-]{36}/, { timeout: 60_000 });
        sourceId = conversationIdOf(page);
        const approve = page.locator('[data-testid$="-approval-approve"]').last();
        const saved = () => tasksFrom(journey.person, sourceId).then((rows) => rows.length);
        await expect
          .poll(async () => (await approve.isVisible()) || (await saved()) === 1, {
            timeout: 120_000,
          })
          .toBe(true);
        if ((await saved()) === 0) await approve.click();
        await expect.poll(saved, { timeout: 60_000 }).toBe(1);
        taskId = (await tasksFrom(journey.person, sourceId))[0]?.id ?? "";
        await expect(page.locator(`a[data-testid$="-${taskId}"]`)).toBeVisible();
      },
    );
    await journey.step(
      "Start the task while the source chat stays open",
      "The question of the task appears in the source chat with both routes, without a reload",
      async () => {
        await journey.person.post(`/v1/tasks/${taskId}/runs`, {});
        await expect(page.getByTestId(NORTH)).toBeVisible({ timeout: 120_000 });
        const [run] = await runsOf(journey.person, taskId);
        expect(run).toMatchObject({ state: "waiting", waiting_reason: "question" });
        expect(run?.conversation_id).not.toBe(sourceId);
        return "The run waits in its own chat and its question is shown in the source chat";
      },
    );
    await journey.step(
      "Choose “North” with the keyboard",
      "The answer reaches the run once, the run goes on and the person stays in the source chat",
      async () => {
        await page.getByTestId(NORTH).focus();
        await page.keyboard.press("Enter");
        await expect(page.getByTestId(NORTH)).toBeHidden({ timeout: 60_000 });
        await expect
          .poll(() => runsOf(journey.person, taskId).then((rows) => rows[0]?.waiting_reason), {
            timeout: 60_000,
          })
          .not.toBe("question");
        const runs = await runsOf(journey.person, taskId);
        expect(runs).toHaveLength(1);
        expect(runs[0]?.state).not.toBe("failed");
        expect(conversationIdOf(page)).toBe(sourceId);
        return `The same run is now ${runs[0]?.state}; the source chat is still open`;
      },
    );
  },
);
