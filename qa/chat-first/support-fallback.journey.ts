import { randomUUID } from "node:crypto";
import { feedbackDe } from "../../apps/cockpit/src/lib/i18n/feedback.ts";
import type { Engine } from "./engine.ts";
import { expect, journeyTest } from "./journey.ts";

interface IntakeItem {
  readonly id: string;
  readonly title?: string | null;
  readonly body?: string | null;
  readonly evidence?: readonly { readonly excerpt?: string | null }[];
}

async function filingsMentioning(engine: Engine, marker: string): Promise<number> {
  const listed = await engine.get<{ items: { id: string }[] }>("/v1/intake/items?limit=100");
  let filings = 0;
  for (const { id } of listed.items) {
    const item = await engine.get<IntakeItem>(`/v1/intake/items/${id}`);
    if (`${item.title ?? ""}\n${item.body ?? ""}`.includes(marker)) filings += 1;
    filings += (item.evidence ?? []).filter((entry) => entry.excerpt?.includes(marker)).length;
  }
  return filings;
}

journeyTest(
  "chat-first-13-offline-feedback-queues-and-sends",
  "the feedback dialog queues a report while the engine is unreachable and sends it after reconnecting",
  async ({ page, context, journey }) => {
    const marker = `chat-first-offline-${randomUUID().slice(0, 8)}`;
    const delivered: number[] = [];
    page.on("response", (response) => {
      if (
        response.request().method() === "POST" &&
        new URL(response.url()).pathname === "/v1/feedback"
      )
        delivered.push(response.status());
    });
    await journey.step(
      "Open the chat and choose “Report a bug” (feedback.entry)",
      "The feedback dialog opens with a message field",
      async () => {
        await page.goto("/cockpit/chat");
        await page.getByTestId("feedback-open").click();
        await expect(page.getByTestId("feedback-message")).toBeVisible();
      },
      {
        baseline: "feedback-dialog-open",
        target: (current) => current.getByTestId("feedback"),
        mask: (current) => [current.getByTestId("feedback-screenshot-block")],
      },
    );
    await journey.step(
      "Lose the connection to SubKit, describe the problem and send",
      "The dialog confirms that the report waits and is sent once SubKit is reachable; nothing arrives yet",
      async () => {
        await context.setOffline(true);
        await page.getByTestId("feedback-message").fill(`Chat answers nothing (${marker})`);
        await page.getByTestId("feedback-submit").click();
        await expect(page.getByText(feedbackDe["feedback.queued"])).toBeVisible();
        expect(delivered).toEqual([]);
        expect(await filingsMentioning(journey.admin, marker)).toBe(0);
      },
    );
    await journey.step(
      "Reopen the dialog while still offline",
      "The dialog shows one report waiting to be sent",
      async () => {
        await page.getByTestId("feedback-open").click();
        await expect(page.getByTestId("feedback-waiting")).toBeVisible();
        await page.keyboard.press("Escape");
      },
    );
    await journey.step(
      "Reconnect",
      "The queued report is sent once and filed once in the intake of the workspace",
      async () => {
        await context.setOffline(false);
        await expect.poll(() => delivered, { timeout: 60_000 }).toContain(201);
        await expect
          .poll(() => filingsMentioning(journey.admin, marker), {
            timeout: 60_000,
          })
          .toBe(1);
        expect(delivered.filter((status) => status === 201)).toHaveLength(1);
        return `POST /v1/feedback answered ${delivered.join(", ")}; the report is filed once in the intake (as an item or as evidence of an open duplicate)`;
      },
    );
  },
);
