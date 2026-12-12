import { describe, expect, test } from "bun:test";
import { paletteLinkGroups } from "./shell-palette-model";

const words = {
  workflow: "Workflow",
  agent: "Agent",
  conversation: "Unterhaltung",
  untitled: "Ohne Titel",
};
const hrefs = {
  workflow: (id: string) => `/workflows/${id}`,
  agent: (id: string) => `/tasks/${id}`,
  conversation: (id: string) => `/chat/${id}`,
};
const source = {
  pages: [{ id: "page:chat", label: "Chat", sub: "Seite", href: "/chat" }],
  workflows: [
    { id: "w1", name: "Rechnungen ablegen", category: "Finanzen" },
    { id: "w2", name: "Offene Issues", category: null },
    { id: "w3", name: "Dritter" },
  ],
  agents: [{ id: "a1", name: "Lead-Recherche" }],
  conversations: [{ id: "c1", title: null }],
  settings: [
    { id: "setting:ai", label: "KI & Modelle", sub: "Einstellung", href: "/settings?area=ai" },
  ],
};

describe("command palette", () => {
  test("groups pages, workflows, agents, conversations and settings in that order", () => {
    const { groups } = paletteLinkGroups(source, words, hrefs);
    expect(groups.map((group) => group.id)).toEqual([
      "pages",
      "workflows",
      "agents",
      "conversations",
      "settings",
    ]);
    expect(groups[1]?.items[0]).toEqual({
      id: "workflow:w1",
      label: "Rechnungen ablegen",
      sub: "Finanzen",
      href: "/workflows/w1",
    });
    expect(groups[1]?.items[1]?.sub).toBe("Workflow");
    expect(groups[3]?.items[0]).toMatchObject({ label: "Ohne Titel", href: "/chat/c1" });
  });

  test("an empty query shows recent records first, then the pages", () => {
    const { recent } = paletteLinkGroups(source, words, hrefs);
    expect(recent.map((group) => group.id)).toEqual(["recent", "pages"]);
    expect(recent[0]?.items.map((item) => item.id)).toEqual([
      "workflow:w1",
      "workflow:w2",
      "agent:a1",
      "conversation:c1",
    ]);
  });
});
