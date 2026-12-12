import { describe, expect, test } from "bun:test";
import { questionClass, typedReply, typedYesNo } from "./typed-reply.ts";

const confirm = { tool_name: "ask_user_confirm", input: { question: "Send the reminder?" } };
const choice = {
  tool_name: "ask_user_choice",
  input: {
    question: "When?",
    options: [
      { value: "today", label: "Today" },
      { value: "tomorrow", label: "Tomorrow morning" },
      { value: "nordic", label: "Nordic office" },
    ],
  },
};

describe("a typed reply while a question is open", () => {
  test("a clear yes or no answers a plain confirmation", () => {
    for (const text of ["ja", "Yes!", "  ok. ", "Mach das", "allow once"])
      expect(typedReply(confirm, text)).toEqual({ kind: "answer", output: { confirmed: true } });
    for (const text of ["nein", "No.", "lieber nicht", "Abbrechen"])
      expect(typedReply(confirm, text)).toEqual({ kind: "answer", output: { confirmed: false } });
  });

  test("anything else leaves the confirmation open and reaches the agent as a message", () => {
    for (const text of ["sounds good, go ahead", "yes but only to Ada", "what does it send?", ""])
      expect(typedReply(confirm, text)).toEqual({ kind: "message" });
  });

  test("a reply that names exactly one option answers a choice", () => {
    expect(typedReply(choice, "today")).toEqual({ kind: "answer", output: { value: "today" } });
    expect(typedReply(choice, "Tomorrow morning.")).toEqual({
      kind: "answer",
      output: { value: "tomorrow" },
    });
  });

  test("a partial or unknown option is not an answer", () => {
    for (const text of ["morning", "no", "today or tomorrow", "Nord"])
      expect(typedReply(choice, text)).toEqual({ kind: "message" });
  });

  test("a reply that names two options at once is not an answer", () => {
    const twice = {
      tool_name: "ask_user_choice",
      input: {
        options: [
          { value: "a", label: "Berlin" },
          { value: "berlin", label: "Hamburg" },
        ],
      },
    };
    expect(typedReply(twice, "berlin")).toEqual({ kind: "message" });
  });

  test("a multi-choice question is answered with its controls only", () => {
    const multi = { tool_name: "ask_user_multi", input: { options: choice.input.options } };
    expect(typedReply(multi, "today")).toEqual({ kind: "message" });
  });

  test("a text question and a form with one field take the reply as the answer", () => {
    expect(typedReply({ tool_name: "ask_user_text" }, "Berlin")).toEqual({
      kind: "answer",
      output: { text: "Berlin" },
    });
    const form = { tool_name: "ask_user_form", input: { fields: [{ name: "email" }] } };
    expect(typedReply(form, "ada@example.com")).toEqual({
      kind: "answer",
      output: { email: "ada@example.com" },
    });
  });

  test("a form with several fields stays open", () => {
    const form = { tool_name: "ask_user_form", input: { fields: [{ name: "a" }, { name: "b" }] } };
    expect(typedReply(form, "Berlin Germany")).toEqual({ kind: "message" });
  });

  test("yes and no ignore case, spacing and closing punctuation", () => {
    expect(typedYesNo("  JA !")).toBe(true);
    expect(typedYesNo("do  it")).toBe(true);
    expect(typedYesNo("nö")).toBe(false);
    expect(typedYesNo("vielleicht")).toBeNull();
    expect(typedYesNo("ja ".repeat(10))).toBeNull();
  });

  test("English yes and hold replies are understood as whole replies", () => {
    for (const yes of ["yeah", "yep", "confirm", "ship it", "go ahead", "do it", "Yeah."])
      expect(typedYesNo(yes)).toBe(true);
    for (const no of ["wait", "hold on", "not now", "stop", "Hold on!", "cancel"])
      expect(typedYesNo(no)).toBe(false);
  });

  test("a yes or hold word inside a longer reply decides nothing", () => {
    for (const reply of [
      "yeah but change the recipient",
      "confirmation needed first",
      "ship it to another address",
      "wait for the report",
      "hold on to the draft",
      "not now but tomorrow",
      "stopwatch",
      "yeahh",
    ])
      expect(typedYesNo(reply)).toBeNull();
  });
});

describe("a typed yes answers the one open approval card", () => {
  const authority = [
    { question: "Send the reminder?", commit_intent: { kind: "execute_confirmed_tool_call" } },
    { question: "Write the file?", kind: "external_write" },
    { question: "Save the draft?", kind: "save_workflow_draft" },
    { question: "Delete it?", destructive: true },
    { question: "PATCH the record?", effect: { connector: "CRM", method: "PATCH" } },
    { question: "Run on your Mac?", device: { tool: "shell" } },
    { question: "Apply these changes?", diffs: [{ label: "a" }] },
  ];

  test("a clear yes or no answers a confirmation that lets a write or effect run", () => {
    for (const input of authority) {
      const question = { tool_name: "ask_user_confirm", input };
      expect(questionClass(question)).toBe("authority");
      expect(typedReply(question, "ja, speichern")).toEqual({
        kind: "answer",
        output: { confirmed: true },
      });
      expect(typedReply(question, "nein")).toEqual({
        kind: "answer",
        output: { confirmed: false },
      });
    }
  });

  test("anything but a clear yes or no stays a message on an approval card", () => {
    const question = { tool_name: "ask_user_confirm", input: authority[0] };
    for (const text of ["ja, aber nur für Ada", "what does it send?", "Berlin"])
      expect(typedReply(question, text)).toEqual({ kind: "message" });
  });

  test("an approval that needs a link is answered with its buttons only", () => {
    for (const input of [
      { question: "Allow once?", approval_url: "https://subkit.example/approve/1" },
      { question: "Sign in again?", authorization_url: "https://id.example/authorize" },
    ]) {
      const question = { tool_name: "ask_user_confirm", input };
      expect(questionClass(question)).toBe("button_only");
      expect(typedReply(question, "ja")).toEqual({ kind: "message" });
    }
  });

  test("a support request is sent with its button only, never by a typed yes", () => {
    const question = {
      tool_name: "ask_user_confirm",
      input: { kind: "support_report", question: "Der Lauf bricht ab.", report: { problem: "x" } },
    };
    expect(questionClass(question)).toBe("button_only");
    expect(typedReply(question, "ja")).toEqual({ kind: "message" });
  });

  test("a typed yes approves the single open save-and-run card", () => {
    const question = {
      tool_name: "ask_user_choice",
      input: {
        ...choice.input,
        default: "tomorrow",
        commit_intent: { kind: "execute_confirmed_tool_call" },
      },
    };
    expect(questionClass(question)).toBe("authority");
    for (const text of ["ja", "los", "passt", "mach", "ja, speichern", "go ahead"])
      expect(typedReply(question, text), text).toEqual({
        kind: "answer",
        output: { value: "tomorrow" },
      });
    expect(typedReply(question, "today")).toEqual({ kind: "answer", output: { value: "today" } });
    expect(typedReply(question, "ja, aber nur heute")).toEqual({ kind: "message" });
  });

  test("a typed yes without a recommended option stays a message", () => {
    const question = {
      tool_name: "ask_user_choice",
      input: { ...choice.input, commit_intent: { kind: "execute_confirmed_tool_call" } },
    };
    expect(typedReply(question, "ja")).toEqual({ kind: "message" });
  });

  test("a typed yes approves a run form whose inputs all have values", () => {
    const form = (fields: unknown[]) => ({
      tool_name: "ask_user_form",
      input: { question: "Run it?", fields, commit_intent: { kind: "run_workflow" } },
    });
    expect(typedReply(form([{ name: "day", type: "text", default: "tomorrow" }]), "los")).toEqual({
      kind: "answer",
      output: { day: "tomorrow" },
    });
    expect(typedReply(form([{ name: "day", type: "text" }]), "ja")).toEqual({ kind: "message" });
  });

  test("a plain question with nothing attached takes typed answers", () => {
    expect(questionClass(confirm)).toBe("typed");
    expect(
      questionClass({ tool_name: "ask_user_confirm", input: { question: "Ok?", kind: "generic" } }),
    ).toBe("typed");
    expect(questionClass(choice)).toBe("typed");
    expect(questionClass({ tool_name: "ask_user_text" })).toBe("typed");
  });
});

describe("a form that asks for a secret", () => {
  test("refuses typed text so it is never stored as a message", () => {
    for (const field of [
      { name: "token", type: "password" },
      { name: "key", type: "text", sensitive: true },
    ]) {
      const question = { tool_name: "ask_user_form", input: { fields: [field] } };
      expect(questionClass(question)).toBe("secret");
      expect(typedReply(question, "sk-live-123")).toEqual({ kind: "refused" });
    }
  });
});

describe("a typed option number answers the numbered card", () => {
  const numbered = {
    tool_name: "ask_user_choice",
    input: {
      question: "Which slot?",
      options: [
        { value: "mon", label: "Team sync", description: "Mon 10:00" },
        { value: "tue", label: "Team sync", description: "Tue 14:00" },
        { value: "wed", label: "Team sync", description: "Wed 09:00" },
      ],
    },
  };

  test("a typed 2 or 2. picks the second option", () => {
    for (const text of ["2", "2.", " 2 "])
      expect(typedReply(numbered, text)).toEqual({ kind: "answer", output: { value: "tue" } });
    expect(typedReply(numbered, "1")).toEqual({ kind: "answer", output: { value: "mon" } });
  });

  test("a number outside the options or a list on a single choice does not match", () => {
    for (const text of ["0", "4", "-1", "1, 3", "2a", "02x"])
      expect(typedReply(numbered, text)).toEqual({ kind: "message" });
  });

  test("an exact label wins over an option number", () => {
    const labelled = {
      tool_name: "ask_user_choice",
      input: {
        options: [
          { value: "first", label: "3" },
          { value: "second", label: "1 week" },
          { value: "third", label: "2 weeks" },
        ],
      },
    };
    expect(typedReply(labelled, "3")).toEqual({ kind: "answer", output: { value: "first" } });
    expect(typedReply(labelled, "2")).toEqual({ kind: "answer", output: { value: "second" } });
  });

  test("numbers count only the options a card can show", () => {
    const sparse = {
      tool_name: "ask_user_choice",
      input: {
        options: [{ label: "broken" }, { value: "a", label: "A" }, { value: "b", label: "B" }],
      },
    };
    expect(typedReply(sparse, "2")).toEqual({ kind: "answer", output: { value: "b" } });
  });

  test("a typed number picks the option on a commit choice card too", () => {
    const commit = {
      tool_name: "ask_user_choice",
      input: {
        question: "Which sheet?",
        commit_intent: { kind: "execute_confirmed_tool_call" },
        options: [
          { value: "finance", label: "Finance" },
          { value: "inbox", label: "Inbox" },
        ],
      },
    };
    expect(questionClass(commit)).toBe("authority");
    expect(typedReply(commit, "2")).toEqual({ kind: "answer", output: { value: "inbox" } });
    expect(typedReply(commit, "3")).toEqual({ kind: "message" });
  });

  test("a typed list of numbers picks those options on a multi-select card", () => {
    const multi = { tool_name: "ask_user_multi", input: numbered.input };
    expect(typedReply(multi, "1, 3")).toEqual({
      kind: "answer",
      output: { values: ["mon", "wed"] },
    });
    expect(typedReply(multi, "3 1 3")).toEqual({
      kind: "answer",
      output: { values: ["mon", "wed"] },
    });
    expect(typedReply(multi, "2.")).toEqual({ kind: "answer", output: { values: ["tue"] } });
    for (const text of ["1, 4", "0", "1, Team sync", "today"])
      expect(typedReply(multi, text)).toEqual({ kind: "message" });
  });

  test("a typed list outside the multi-select limits stays a message", () => {
    const limited = { tool_name: "ask_user_multi", input: { ...numbered.input, min: 2, max: 2 } };
    expect(typedReply(limited, "1")).toEqual({ kind: "message" });
    expect(typedReply(limited, "1, 2, 3")).toEqual({ kind: "message" });
    expect(typedReply(limited, "1, 2")).toEqual({
      kind: "answer",
      output: { values: ["mon", "tue"] },
    });
  });
});
