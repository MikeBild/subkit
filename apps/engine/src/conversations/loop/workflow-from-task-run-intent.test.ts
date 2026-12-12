import { describe, expect, test } from "bun:test";
import { detectUserIntent } from "../intent-detector.ts";
import { detectAuthoringIntent } from "./authoring-intent.ts";
import { creationKind } from "./creation-request.ts";

const RUN_ID = "1a4b6269-0d3e-4a51-9c3f-2b7e8f1d4c60";

const CONTINUE_PROMPTS = {
  de: `Baue aus der Aufgabe \u201eT\u00e4glicher Research-Bericht\u201c einen Workflow. Nimm ihren abgeschlossenen Run ${RUN_ID} vom 07.12.2026, 08:00 \u0075nd f\u00fchre dieselben Schritte als feste Schritte aus.`,
  en: `Build a workflow from the task “Daily research report”. Use its completed run ${RUN_ID} from Dec 7, 2026, 8:00 AM and carry out the same steps as fixed steps.`,
} as const;

describe("building a workflow from a task run", () => {
  for (const [language, prompt] of Object.entries(CONTINUE_PROMPTS)) {
    test(`the ${language} Cockpit prompt opens workflow authoring`, () => {
      expect(detectAuthoringIntent(prompt)).toBe(true);
      expect(creationKind(prompt)).toBe("workflow");
    });

    test(`the ${language} Cockpit prompt never forces a workflow run`, () => {
      const intent = detectUserIntent(prompt);
      expect(intent.forceTool).toBeUndefined();
      expect(intent.startNewWorkflow).toBe(true);
    });
  }

  test("asking to build an agent from a task still opens agent authoring", () => {
    expect(creationKind("Baue eine Aufgabe, die jeden Morgen die News zusammenfasst")).toBe(
      "agent",
    );
    expect(creationKind("Build a task that summarizes the news every morning")).toBe("agent");
  });

  test("running a saved workflow by name still forces the run", () => {
    expect(detectUserIntent("f\u00fchre meine github workflow aus").forceTool).toBe("run_workflow");
  });
});
