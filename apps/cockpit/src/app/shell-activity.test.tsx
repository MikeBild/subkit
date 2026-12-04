import { describe, expect, test } from "bun:test";
import { render } from "@/components/cockpit/patterns/test-utils";
import { translate } from "@/lib/i18n";
import { ShellActivityList, ShellActivityTrigger, shellActivityLabel } from "./shell-activity";
import { ACTIVE_RUN_STATUSES, shellActivity } from "./shell-activity-model";

const run = (id: string, status: string, workflow_name: string | null = "Sync") => ({
  id,
  status,
  workflow_name,
});
const task = (id: string, state: string | null, waiting_reason: string | null = null) => ({
  id,
  name: "Wochenbericht",
  latest_run: state ? { state, waiting_reason } : null,
});

describe("top-bar activity model", () => {
  test("asks only for runs that are still under way", () => {
    expect(ACTIVE_RUN_STATUSES.split(",")).toEqual([
      "queued",
      "running",
      "waiting_for_device",
      "waiting_for_mcp_task",
    ]);
  });

  test("counts busy runs and tasks, maps them to the vocabulary and hides when idle", () => {
    const view = shellActivity({
      runs: [run("r1", "running"), run("r2", "waiting_for_device"), run("r3", "succeeded")],
      tasks: [
        task("t1", "waiting", "question"),
        task("t2", "waiting", "budget"),
        task("t3", "completed"),
        task("t4", null),
      ],
      attentionBadge: null,
    });
    expect(view.running).toBe(3);
    expect(view.waiting).toBe(1);
    expect(view.hidden).toBe(false);
    expect(view.items.map((item) => [item.id, item.state])).toEqual([
      ["t1", "you"],
      ["r2", "service"],
      ["t2", "service"],
      ["r1", "running"],
    ]);
    expect(view.items[0]?.href).toBe("/tasks/t1");
    expect(view.items.find((item) => item.id === "r1")?.href).toBe("/runs/r1");
    expect(
      shellActivity({ runs: [run("r3", "succeeded")], tasks: [], attentionBadge: 0 }).hidden,
    ).toBe(true);
  });

  test("a result ready to confirm waits for you", () => {
    const view = shellActivity({
      runs: [],
      tasks: [task("t1", "result_ready")],
      attentionBadge: null,
    });
    expect(view.items[0]?.state).toBe("you");
  });

  test("the waiting count is the sidebar's attention number when it is known", () => {
    const view = shellActivity({
      runs: [],
      tasks: [task("t1", "waiting", "question")],
      attentionBadge: 4,
    });
    expect(view.waiting).toBe(4);
    expect(shellActivity({ runs: [], tasks: [], attentionBadge: 2 }).hidden).toBe(false);
  });

  test("lists at most five entries", () => {
    const runs = Array.from({ length: 8 }, (_, index) => run(`r${index}`, "running"));
    const view = shellActivity({ runs, tasks: [], attentionBadge: null });
    expect(view.running).toBe(8);
    expect(view.items).toHaveLength(5);
  });
});

describe("top-bar activity view", () => {
  const view = shellActivity({
    runs: [run("r1", "running"), run("r2", "queued", null)],
    tasks: [task("t1", "waiting", "approval")],
    attentionBadge: 1,
  });

  test("the trigger shows counts with vocabulary icons and says them in words", () => {
    const html = render(<ShellActivityTrigger view={view} />, "de");
    expect(html).toContain('data-testid="shell-activity-running"');
    expect(html).toContain('data-testid="shell-activity-waiting"');
    expect(html).toContain('data-state="running"');
    expect(html).toContain('data-state="you"');
    const de = (key: Parameters<typeof translate>[1], values?: Record<string, string | number>) =>
      translate("de", key, values);
    const en = (key: Parameters<typeof translate>[1], values?: Record<string, string | number>) =>
      translate("en", key, values);
    expect(shellActivityLabel(de, view)).toBe("2 laufen, 1 wartet auf dich");
    expect(shellActivityLabel(en, view)).toBe("2 running, 1 waiting for you");
  });

  test("the list names each entry, links it and shows its state in the vocabulary", () => {
    const html = render(<ShellActivityList view={view} />, "de");
    expect(html).toContain('data-testid="shell-activity-item-task-t1"');
    expect(html).toContain('data-testid="shell-activity-item-workflow-r1"');
    expect(html).toContain("Aufgabe");
    const quoted = (name: string) => translate("de", "shellActivity.quoted", { name });
    expect(html).toContain(quoted("Wochenbericht"));
    expect(html).toContain(quoted("Sync"));
    expect(html).toContain(quoted(translate("de", "shellActivity.unnamed")));
    expect(html).toContain("Wartet auf dich");
    expect(html).toContain("Bereitet vor");
    expect(html).toContain('data-size="xs"');
    expect(html).not.toContain("shell-activity-overview");
    expect(html).not.toMatch(/text-\[/);
  });

  test("waiting entries the list cannot show point to the overview", () => {
    const only = shellActivity({ runs: [], tasks: [], attentionBadge: 3 });
    const html = render(<ShellActivityList view={only} />, "en");
    expect(html).toContain('data-testid="shell-activity-overview"');
    expect(html).toContain("Everything waiting for you is on the overview.");
  });
});
