import { describe, expect, it } from "bun:test";
import { auditQuery, highlightedEntry } from "./audit-model";

describe("audit", () => {
  it("forwards link filters and known ids from the address", () => {
    const q = auditQuery(
      "?result=denied&workflow_id=w1&ignored=x",
      { resource_type: "workflow", action: "a,b" },
      { resource_types: "execution" },
    );
    expect(q).toEqual({
      resource_types: "execution",
      resource_type: "workflow",
      result: "denied",
      workflow_id: "w1",
      action: "a,b",
    });
  });
  it("reads the highlighted entry id and rejects odd values", () => {
    expect(highlightedEntry("?entry=0b6a1f2c-1111-2222-3333-444455556666")).toBe(
      "0b6a1f2c-1111-2222-3333-444455556666",
    );
    expect(highlightedEntry("?entry=<script>")).toBeNull();
    expect(highlightedEntry("")).toBeNull();
  });
});
