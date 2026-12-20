import { describe, expect, test } from "bun:test";
import { answerableRun, answerProblem, answerUntil } from "./task-needs-you";

const run = { id: "r", state: "waiting", waiting_reason: "question", conversation_id: "c" };

describe("a run that waits on the person", () => {
  test("only an open question or approval with a conversation can be answered in place", () => {
    expect(answerableRun(run)?.conversation_id).toBe("c");
    expect(answerableRun({ ...run, waiting_reason: "approval" })).not.toBeNull();
    for (const other of [
      { ...run, waiting_reason: "budget" },
      { ...run, waiting_reason: "no_progress" },
      { ...run, state: "running" },
      { ...run, conversation_id: null },
    ])
      expect(answerableRun(other)).toBeNull();
    expect(answerableRun(null)).toBeNull();
  });

  test("an answer counts until the question expires or the next start replaces the run", () => {
    const expiresAt = "2027-04-03T08:00:00.000Z";
    const deadlineAt = "2027-03-27T12:00:00.000Z";
    expect(answerUntil({ expiresAt, deadlineAt })).toBe(expiresAt);
    expect(answerUntil({ expiresAt, deadlineAt, nextStartAt: "2027-03-28T06:00:00.000Z" })).toBe(
      "2027-03-28T06:00:00.000Z",
    );
    expect(answerUntil({ expiresAt, deadlineAt, nextStartAt: "2027-03-27T09:00:00.000Z" })).toBe(
      deadlineAt,
    );
    expect(answerUntil({ expiresAt: null })).toBeNull();
  });

  test("a card someone else settled is closed, everything else can be tried again", () => {
    const failure = () => "retry" as const;
    for (const code of ["card_already_answered", "card_expired", "card_cancelled"])
      expect(answerProblem({ status: 409, code }, failure)).toBe("closed");
    expect(answerProblem({ status: 409, code: "card_busy" }, failure)).toBe("retry");
    expect(answerProblem(new Error("offline"), failure)).toBe("retry");
  });
});
