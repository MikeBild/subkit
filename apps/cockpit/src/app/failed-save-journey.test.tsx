import { expect } from "bun:test";
import type { Locale } from "@/lib/i18n";
import { CONVERSATION, conversationRecord, textMessage } from "./conversation-journey-fixtures";
import { type Journey, journeys, mount } from "./journey-fixtures";
import { BASE_PERMISSIONS, NOW, USER } from "./workspace-journey-fixtures";

const isolated = journeys(import.meta.path);

const PROMPT = "please save a task that plans the delivery route";
const CLAIM = "The task is saved.";
const WORDS = {
  en: {
    saved: "Saved a task",
    notSaved: "Task not saved",
    retry: "Ask again with a name, a goal and how to tell that it is done.",
    reason: "The details of this step name the reason. Ask again once it is resolved.",
    notRun: "Action not run",
    askAgain: "This action did not run and changed nothing. Ask again and say what you need.",
  },
  de: {
    saved: "Aufgabe gespeichert",
    notSaved: "Aufgabe nicht gespeichert",
    retry:
      "Frag noch einmal und nenne einen Namen, ein Ziel und woran man erkennt, dass sie erledigt ist.",
    reason:
      "Die Details dieses Schritts nennen den Grund. Versuch es erneut, sobald er behoben ist.",
    notRun: "Aktion nicht ausgeführt",
    askAgain:
      "Diese Aktion lief nicht und hat nichts geändert. Frag noch einmal und sag, was du brauchst.",
  },
} as const;

const failed = (error_code: string) => ({
  ok: false,
  error_code,
  message: "It did not run and changed nothing.",
  next_best_actions: [],
});

function step(id: string, tool: string, output: { ok: boolean }) {
  return {
    id: `message-${id}`,
    role: "assistant",
    parts: [
      { type: "tool_call", call_id: id, tool, input: {} },
      { type: "tool_result", call_id: id, output, outcome: output.ok ? "ok" : "error" },
    ],
    model: null,
    created_at: NOW,
  };
}

function open(locale: Locale, turn: readonly unknown[]): Promise<Journey> {
  const base = `/v1/conversations/${CONVERSATION}`;
  return mount(`/chat/${CONVERSATION}`, {
    locale,
    permissions: [...BASE_PERMISSIONS, "conversation:read", "conversation:write"],
    routes: {
      "/v1/conversations": () => ({ items: [], next_cursor: null }),
      [base]: () => ({
        conversation: conversationRecord("Delivery route"),
        owner: { id: USER, kind: "user", name: "Mira" },
        created_resources: [],
        messages: [textMessage("m1", "user", PROMPT), ...turn],
        tool_calls: [],
        draft: null,
        playbook: null,
        resume_summary: null,
      }),
      [`${base}/tool-policies`]: () => ({ policies: {}, eligible_no_confirm_tools: [] }),
    },
  });
}

const transcript = (app: Journey) => app.find("chat-transcript")?.textContent ?? "";

async function details(app: Journey, callId: string): Promise<string> {
  const suffix = `-step-${callId}-toggle`;
  const toggle = app.dom.window.document.querySelector(`[data-testid$="${suffix}"]`);
  const testId = toggle?.getAttribute("data-testid") ?? "";
  expect(testId).toEndWith(suffix);
  await app.click(testId);
  return app.find(testId.replace(/-toggle$/, ""))?.textContent ?? "";
}

for (const locale of ["en", "de"] as const) {
  const words = WORDS[locale];

  isolated(
    `Failed save (${locale}) › bug #1826: a rejected save_task says that no task was saved and how to retry`,
    async () => {
      const app = await open(locale, [
        step("save", "save_task", failed("tool_input_rejected")),
        textMessage("m3", "assistant", CLAIM),
      ]);
      const notice = app.find("chat-task-not-saved")?.textContent;
      expect(notice).toContain(words.notSaved);
      expect(notice).toContain(words.retry);
      const row = await details(app, "save");
      expect(row).toContain(words.notSaved);
      expect(row).toContain(words.retry);
      expect(transcript(app)).not.toContain(words.saved);
      expect(app.missingKeys()).toEqual([]);
    },
  );

  isolated(
    `Failed save (${locale}) › any other rejected action reads as not run and says what to do`,
    async () => {
      const app = await open(locale, [
        step("write", "delete_connector", failed("tool_input_rejected")),
        step("read", "list_users", failed("tool_not_offered")),
        textMessage("m3", "assistant", "Done."),
      ]);
      for (const callId of ["write", "read"]) {
        const row = await details(app, callId);
        expect(row).toContain(words.notRun);
        expect(row).toContain(words.askAgain);
      }
      expect(transcript(app)).not.toContain(app.t("tool.name.deleteConnector"));
      expect(transcript(app)).not.toContain(app.t("tool.background.listUsers.past"));
      expect(app.find("chat-task-not-saved")).toBeNull();
      expect(app.missingKeys()).toEqual([]);
    },
  );
}

isolated("Failed save › a save_task that ran and failed points to its reason", async () => {
  const app = await open("en", [step("save", "save_task", failed("task_forbidden"))]);
  expect(app.find("chat-task-not-saved")?.textContent).toContain(WORDS.en.reason);
  const row = await details(app, "save");
  expect(row).toContain(WORDS.en.notSaved);
  expect(row).not.toContain(WORDS.en.retry);
});

isolated("Failed save › a corrected save in the same turn leaves no notice", async () => {
  const app = await open("en", [
    step("first", "save_task", failed("task_invalid")),
    step("second", "save_task", { ok: true }),
    textMessage("m3", "assistant", CLAIM),
  ]);
  expect(app.find("chat-task-not-saved")).toBeNull();
  expect(await details(app, "first")).toContain(WORDS.en.notSaved);
  expect(await details(app, "second")).toContain(WORDS.en.saved);
});

isolated("Failed save › the notice belongs to the last turn only", async () => {
  const app = await open("en", [
    step("save", "save_task", failed("tool_input_rejected")),
    textMessage("m3", "assistant", CLAIM),
    textMessage("m4", "user", "never mind"),
    textMessage("m5", "assistant", "All right."),
  ]);
  expect(app.find("chat-task-not-saved")).toBeNull();
  expect(await details(app, "save")).toContain(WORDS.en.notSaved);
});
