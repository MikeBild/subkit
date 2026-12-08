import { describe, expect, it } from "bun:test";
import type { TurnEvent } from "../types.ts";
import { creationKind, creationUnfinished, openCreationRequest } from "./creation-request.ts";

function results(...tools: string[]): TurnEvent[] {
  return tools.map(
    (tool) => ({ type: "tool_result", tool, output: { ok: true } }) as unknown as TurnEvent,
  );
}

describe("creationKind", () => {
  it("recognizes workflow, agent and connector creation in German and English", () => {
    expect(
      creationKind("schreibe mir einen workflow der mir das wetter von morgen in berlin ausgibt"),
    ).toBe("workflow");
    expect(creationKind("erstelle mir einen Agenten, der jeden Morgen die Wetterlage meldet")).toBe(
      "agent",
    );
    expect(creationKind("create an agent that summarizes my open issues every Monday")).toBe(
      "agent",
    );
    expect(creationKind("richte eine Aufgabe ein, die jeden Morgen die Rechnungen meldet")).toBe(
      "agent",
    );
    expect(creationKind("create a HubSpot connector")).toBe("connector");
  });

  it("ignores runs, listings, questions and an explicit no-run request", () => {
    expect(creationKind("starte die Aufgabe jetzt")).toBeNull();
    expect(creationKind("list my agents")).toBeNull();
    expect(creationKind("Please list every step of the onboarding process.")).toBeNull();
    expect(creationKind("Ich richte einen MCP-Server ein.")).toBeNull();
    expect(creationKind("warum ist der Lauf fehlgeschlagen?")).toBeNull();
    expect(creationKind("create a workflow but do not run it")).toBeNull();
  });
});

describe("openCreationRequest", () => {
  const base = { taskRun: false, latestUserText: null, earlierTools: new Set<string>() };

  it("reopens the request after an answered question until its trial ran", () => {
    const resumed = {
      ...base,
      ingestedUserMessage: null,
      resumedAnswer: true,
      latestUserText: "erstelle mir einen Agenten, der jeden Morgen die Wetterlage meldet",
    };
    expect(openCreationRequest(resumed)).toBe("agent");
    expect(openCreationRequest({ ...resumed, earlierTools: new Set(["save_task"]) })).toBeNull();
    expect(openCreationRequest({ ...resumed, resumedAnswer: false })).toBeNull();
    expect(openCreationRequest({ ...resumed, taskRun: true })).toBeNull();
  });
});

describe("creationUnfinished", () => {
  const base = {
    pendingElicitation: false,
    committed: false,
    stopped: false,
    budget: 20,
    outputCut: false,
    canAuthor: true,
  };

  it("flags a request that ended on prose and accepts its trial, a question or an abstention", () => {
    expect(creationUnfinished({ ...base, kind: "workflow", events: results() })).toBe(true);
    expect(
      creationUnfinished({ ...base, kind: "workflow", events: results("dry_run_workflow") }),
    ).toBe(false);
    expect(
      creationUnfinished({ ...base, kind: "agent", events: results("dry_run_workflow") }),
    ).toBe(true);
    expect(
      creationUnfinished({
        ...base,
        kind: "agent",
        events: results("dry_run_workflow", "save_task"),
      }),
    ).toBe(false);
    expect(creationUnfinished({ ...base, kind: "agent", events: results("ask_user_form") })).toBe(
      false,
    );
    expect(creationUnfinished({ ...base, kind: "connector", events: results("cannot_help") })).toBe(
      false,
    );
  });

  it("does not continue a stopped, waiting or unsupported turn", () => {
    const events = results();
    expect(creationUnfinished({ ...base, kind: null, events })).toBe(false);
    expect(creationUnfinished({ ...base, kind: "workflow", events, stopped: true })).toBe(false);
    expect(creationUnfinished({ ...base, kind: "workflow", events, outputCut: true })).toBe(false);
    expect(
      creationUnfinished({ ...base, kind: "workflow", events, pendingElicitation: true }),
    ).toBe(false);
    expect(creationUnfinished({ ...base, kind: "workflow", events, canAuthor: false })).toBe(false);
  });

  it("continues an unfinished creation whatever the previous palette held", () => {
    const withoutPreview = { ...base, paletteTools: ["list_workflows", "get_workflow"] };
    expect(creationUnfinished({ ...withoutPreview, kind: "workflow", events: results() })).toBe(
      true,
    );
    expect(creationUnfinished({ ...withoutPreview, kind: "connector", events: results() })).toBe(
      true,
    );
  });
});
