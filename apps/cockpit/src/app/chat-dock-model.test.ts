import { describe, expect, test } from "bun:test";
import {
  dockContextName,
  dockHref,
  dockReference,
  dockVisible,
  pageSubject,
} from "./chat-dock-model";
import { chatSeedFromUrl, chatTargetFromUrl } from "./links";

const ID = "018f4b4a-6d33-7b3a-9c2d-123456789abc";
const FILE = `fid_${ID}`;

describe("page subject", () => {
  test("names the record a detail route shows", () => {
    expect(pageSubject(`/workflows/${ID}`)).toEqual({ type: "workflow", id: ID });
    expect(pageSubject(`/tasks/${ID}`)).toEqual({ type: "task", id: ID });
    expect(pageSubject(`/knowledge/${ID}`)).toEqual({ type: "knowledge_source", id: ID });
    expect(pageSubject(`/files/${FILE}`)).toEqual({ type: "file", id: FILE });
  });

  test("lists, nested routes and foreign ids have no subject", () => {
    expect(pageSubject("/workflows")).toBeNull();
    expect(pageSubject(`/workflows/${ID}/runs`)).toBeNull();
    expect(pageSubject("/workflows/new")).toBeNull();
    expect(pageSubject(`/audit/${ID}`)).toBeNull();
    expect(pageSubject(`/files/${ID}`)).toBeNull();
  });
});

describe("chat dock", () => {
  test("shows on every page except the chat", () => {
    expect(dockVisible("/workflows")).toBe(true);
    expect(dockVisible("/settings")).toBe(true);
    expect(dockVisible("/chat")).toBe(false);
    expect(dockVisible(`/chat/${ID}`)).toBe(false);
  });

  test("names what the page shows: its own title first, then the rail entry", () => {
    expect(dockContextName({ pageTitle: " Rechnungen ", navLabel: "Workflows" })).toBe(
      "Rechnungen",
    );
    expect(dockContextName({ pageTitle: null, navLabel: "Workflows" })).toBe("Workflows");
    expect(dockContextName({ pageTitle: " ", navLabel: null })).toBeNull();
  });

  test("a workflow, connector, skill or source goes along as a reference", () => {
    expect(dockReference({ type: "workflow", id: ID })).toEqual({ type: "workflow", id: ID });
    expect(dockReference({ type: "skill", id: ID })).toEqual({ type: "skill", id: ID });
    expect(dockReference({ type: "task", id: ID })).toBeNull();
    expect(dockReference({ type: "file", id: FILE })).toBeNull();
    expect(dockReference(null)).toBeNull();
  });

  test("sending opens a new conversation with the text and the page context", () => {
    const href = dockHref({
      text: " Warum fehlt der Lauf? ",
      subject: { type: "workflow", id: ID },
      withContext: true,
    });
    const [path, search = ""] = href.split("?");
    expect(path).toBe("/chat/new");
    const seed = chatSeedFromUrl(`?${search}`);
    expect(seed.prompt).toBe("Warum fehlt der Lauf?");
    expect(seed.send).toBe(true);
    expect(seed.references).toEqual([{ type: "workflow", id: ID }]);
    expect(chatTargetFromUrl(`?${search}`)).toEqual({ workflow_id: ID });
  });

  test("a removed context sends only the text", () => {
    const href = dockHref({
      text: "Hallo",
      subject: { type: "workflow", id: ID },
      withContext: false,
    });
    const seed = chatSeedFromUrl(`?${href.split("?")[1] ?? ""}`);
    expect(seed.prompt).toBe("Hallo");
    expect(seed.references).toEqual([]);
    expect(seed.workflowId).toBeNull();
  });
});
