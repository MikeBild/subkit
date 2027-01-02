import { describe, expect, test } from "bun:test";
import { initialChatPanels, storedPanel } from "./panels";

describe("chat panels", () => {
  test("the list starts open on wide screens unless it was closed", () => {
    expect(initialChatPanels({ width: 1440, list: null, details: null })).toEqual({
      listOpen: true,
      detailsOpen: false,
    });
    expect(initialChatPanels({ width: 1440, list: "closed", details: "open" })).toEqual({
      listOpen: false,
      detailsOpen: true,
    });
  });

  test("a phone opens on the conversation, with list and details closed", () => {
    expect(initialChatPanels({ width: 390, list: "open", details: "open" })).toEqual({
      listOpen: false,
      detailsOpen: false,
    });
  });

  test("remembered details stay closed where they would cover the chat", () => {
    expect(initialChatPanels({ width: 1024, list: "open", details: "open" })).toEqual({
      listOpen: true,
      detailsOpen: false,
    });
    expect(initialChatPanels({ width: 1024, list: "closed", details: "open" })).toEqual({
      listOpen: false,
      detailsOpen: true,
    });
    expect(initialChatPanels({ width: 1280, list: "open", details: "open" })).toEqual({
      listOpen: true,
      detailsOpen: true,
    });
  });

  test("only open and closed are remembered", () => {
    expect(storedPanel("open")).toBe("open");
    expect(storedPanel("closed")).toBe("closed");
    expect(storedPanel("wide-open")).toBeNull();
    expect(storedPanel(null)).toBeNull();
  });
});
