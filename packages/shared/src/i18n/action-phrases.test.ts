import { describe, expect, test } from "bun:test";
import { APPROVAL_CLASS_OF_TOOL, UNGATED_WRITE_TOOLS } from "../approval-classes.ts";
import { ACTION_PHRASES, actionPhrase } from "./action-phrases.ts";
import { RETIRED_ENGLISH, RETIRED_GERMAN } from "./retired-terms.ts";

describe("action phrases", () => {
  test("every tool that can ask has its own words in both languages", () => {
    const tools = [
      ...Object.keys(APPROVAL_CLASS_OF_TOOL),
      ...UNGATED_WRITE_TOOLS,
      "call_connector",
      "probe_connector",
      "read_file",
      "download_file",
      "workspace_approval_change",
    ];
    expect(tools.filter((tool) => !Object.hasOwn(ACTION_PHRASES, tool))).toEqual([]);
    for (const tool of tools)
      for (const locale of ["de", "en"] as const)
        for (const name of [null, "Example"]) {
          const phrase = actionPhrase(tool, name, locale);
          expect(phrase).not.toMatch(/_|\{|\}/);
          for (const rule of locale === "de" ? RETIRED_GERMAN : RETIRED_ENGLISH)
            expect(phrase).not.toMatch(rule);
        }
  });

  test("names the target, also when it contains replacement patterns", () => {
    expect(actionPhrase("delete_connector", "Mail", "de")).toBe("Konnektor „Mail“ löschen");
    expect(actionPhrase("delete_connector", "Mail", "en")).toBe("Delete the connector “Mail”");
    expect(actionPhrase("delete_connector", "R$&D {name} $$", "en")).toBe(
      "Delete the connector “R$&D {name} $$”",
    );
  });

  test("names workflows and tools of connected services without their technical name", () => {
    expect(actionPhrase("wf_customer-mail", "Customer mail", "de")).toBe(
      "Workflow „Customer mail“ ausführen",
    );
    expect(actionPhrase("wf_customer-mail", null, "en")).toBe("Run the workflow “customer-mail”");
    expect(actionPhrase("mcp_finanz-mail__send_mail", "Finanz Mail", "de")).toBe(
      "„send mail“ in „Finanz Mail“ ausführen",
    );
  });

  test("keeps an action without its own words recognizable", () => {
    expect(actionPhrase("some_new_tool", null, "de")).toBe("„some new tool“ ausführen");
    expect(actionPhrase("constructor", null, "en")).toBe("Run “constructor”");
  });
});
