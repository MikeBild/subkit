import { describe, expect, test } from "bun:test";
import { ApiError } from "@/api/client";
import { openProposal } from "./proposal-link";

const ID = "44444444-4444-4444-8444-444444444444";

describe("Open on a change proposal row", () => {
  test("AC-7: Open asks for a fresh link to the proposal and opens its approval page", async () => {
    const requested: string[] = [];
    const opened: string[] = [];
    const outcome = await openProposal(ID, {
      request: async (id) => {
        requested.push(id);
        return { approval_url: "https://engine.test/v1/tool-approvals/decide?grant=skag_fresh" };
      },
      navigate: (url) => opened.push(url),
    });
    expect(outcome).toEqual({ kind: "opened" });
    expect(requested).toEqual([ID]);
    expect(opened).toEqual(["https://engine.test/v1/tool-approvals/decide?grant=skag_fresh"]);
  });

  test("AC-7: a proposal that is no longer open says so and opens nothing", async () => {
    const opened: string[] = [];
    const outcome = await openProposal(ID, {
      request: async () => {
        throw new ApiError(409, { code: "proposal_not_open", message: "closed" }, null);
      },
      navigate: (url) => opened.push(url),
    });
    expect(outcome).toEqual({ kind: "closed" });
    expect(opened).toEqual([]);
  });

  test("AC-7: any other failure is reported and opens nothing", async () => {
    const opened: string[] = [];
    const outcome = await openProposal(ID, {
      request: async () => {
        throw new ApiError(403, { code: "forbidden", message: "no" }, null);
      },
      navigate: (url) => opened.push(url),
    });
    expect(outcome).toEqual({ kind: "failed" });
    expect(opened).toEqual([]);
  });
});
