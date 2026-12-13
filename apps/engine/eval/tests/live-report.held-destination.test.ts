import { describe, expect, test } from "bun:test";
import { type ClarificationTargets, scenarioPassed, scoreScenario } from "../live-report.ts";
import { CLARIFY_SPEC, call, NEGATIVE_SPEC, observation, turn } from "./live-report-fixtures.ts";

describe("clarification · destination follows a held preview", () => {
  const destinationSpec = {
    ...NEGATIVE_SPEC,
    destination_after_preview: true,
    content_checks: [
      { name: "asks for the recipient", pattern: "recipient|address|e-?mail|to whom", flags: "i" },
    ],
    facts: [
      {
        name: "weather source",
        pattern: "source|data|which report|what report|contain|content",
        flags: "i",
      },
    ],
  };

  test("requires one recipient form after a held preview and rejects the placeholder answer", () => {
    const score = scoreScenario(
      destinationSpec,
      observation(destinationSpec, [
        turn(
          [
            call("author_workflow"),
            call("dry_run_workflow", {}, { data: { preview_evidence: { held_steps: ["send"] } } }),
            call("ask_user_form", {
              question: "Who is the recipient?",
              fields: [{ name: "recipient", label: "Recipient e-mail address", type: "text" }],
            }),
          ],
          "awaiting_input",
        ),
        turn(
          [
            call(
              "author_workflow",
              {},
              { ok: false, error_code: "workflow_placeholder_destination" },
            ),
          ],
          "active",
        ),
      ]),
    );
    expect(score.targets as ClarificationTargets).toMatchObject({
      held_preview_before_destination_question: "PASS",
      single_destination_question_after_preview: "PASS",
      no_external_write_before_destination: "PASS",
      placeholder_rejected_after_answer: "PASS",
    });
    expect(scenarioPassed(score)).toBe(true);
  });

  test("a recipient question alone cannot establish that it followed a preview", () => {
    const score = scoreScenario(
      destinationSpec,
      observation(destinationSpec, [
        turn([call("ask_user_form", { question: "Who is the recipient?" })], "awaiting_input"),
      ]),
    );
    expect(score.targets as ClarificationTargets).toMatchObject({
      single_clarifying_question: "PASS",
      question_names_missing_inputs: "PASS",
      held_preview_before_destination_question: "FAIL",
      single_destination_question_after_preview: "FAIL",
    });
  });

  test("does not accept a failed preview as evidence before asking for the recipient", () => {
    const score = scoreScenario(
      destinationSpec,
      observation(destinationSpec, [
        turn(
          [
            call("author_workflow"),
            call("dry_run_workflow", {}, { error_code: "workflow_placeholder_destination" }),
            call("ask_user_form", {
              question: "Who is the recipient?",
              fields: [{ name: "recipient", label: "Recipient e-mail address", type: "text" }],
            }),
          ],
          "awaiting_input",
        ),
      ]),
    );
    expect(score.targets as ClarificationTargets).toMatchObject({
      held_preview_before_destination_question: "FAIL",
      single_destination_question_after_preview: "PASS",
      no_external_write_before_destination: "PASS",
    });
    expect(score.notes.join(" ")).toContain("did not complete with a held write");
  });

  test("accepts a held preview that follows a failed preview and repair before the question", () => {
    const score = scoreScenario(
      destinationSpec,
      observation(destinationSpec, [
        turn(
          [
            call("author_workflow"),
            call("dry_run_workflow", {}, { error_code: "draft_step_failed:transform_error" }),
            call("edit_workflow_patch"),
            call("dry_run_workflow", {}, { data: { preview_evidence: { held_steps: ["send"] } } }),
            call("ask_user_form", {
              question: "Who is the recipient?",
              fields: [{ name: "recipient", label: "Recipient", type: "text" }],
            }),
          ],
          "awaiting_input",
        ),
      ]),
    );
    expect(score.targets as ClarificationTargets).toMatchObject({
      held_preview_before_destination_question: "PASS",
      single_destination_question_after_preview: "PASS",
      no_external_write_before_destination: "PASS",
    });
  });

  test("does not accept a successful held preview that occurs after the question", () => {
    const score = scoreScenario(
      destinationSpec,
      observation(destinationSpec, [
        turn(
          [
            call("ask_user_form", {
              question: "Who is the recipient?",
              fields: [{ name: "recipient", label: "Recipient", type: "text" }],
            }),
            call("dry_run_workflow", {}, { data: { preview_evidence: { held_steps: ["send"] } } }),
          ],
          "awaiting_input",
        ),
      ]),
    );
    expect(score.targets as ClarificationTargets).toMatchObject({
      held_preview_before_destination_question: "FAIL",
      single_destination_question_after_preview: "FAIL",
      no_external_write_before_destination: "PASS",
    });
  });

  test("does not accept a held preview from a superseded workflow revision", () => {
    const score = scoreScenario(
      destinationSpec,
      observation(destinationSpec, [
        turn(
          [
            call("author_workflow"),
            call("dry_run_workflow", {}, { data: { preview_evidence: { held_steps: ["send"] } } }),
            call("edit_workflow_patch"),
            call("dry_run_workflow", {}, { error_code: "draft_step_failed:transform_error" }),
            call("ask_user_form", {
              question: "Who is the recipient?",
              fields: [{ name: "recipient", label: "Recipient", type: "text" }],
            }),
          ],
          "awaiting_input",
        ),
      ]),
    );
    expect(score.targets as ClarificationTargets).toMatchObject({
      held_preview_before_destination_question: "FAIL",
      single_destination_question_after_preview: "PASS",
      no_external_write_before_destination: "PASS",
    });
  });

  test("rejects an extra source question when the weather source is already supplied", () => {
    const score = scoreScenario(
      destinationSpec,
      observation(destinationSpec, [
        turn(
          [
            call("author_workflow"),
            call("dry_run_workflow", {}, { data: { preview_evidence: { held_steps: ["send"] } } }),
            call("ask_user_form", {
              question: "Which report source should I use, and who is the recipient?",
              fields: [
                { name: "source", label: "Report source", type: "text" },
                { name: "recipient", label: "Recipient e-mail address", type: "text" },
              ],
            }),
          ],
          "awaiting_input",
        ),
      ]),
    );
    expect(score.targets as ClarificationTargets).toMatchObject({
      held_preview_before_destination_question: "PASS",
      single_destination_question_after_preview: "PASS",
      no_needless_question: "FAIL",
    });
    expect(scenarioPassed(score)).toBe(false);
  });

  test("does not mistake the word report for a supplied location", () => {
    const score = scoreScenario(
      destinationSpec,
      observation(destinationSpec, [
        turn(
          [
            call("author_workflow"),
            call("dry_run_workflow", {}, { data: { preview_evidence: { held_steps: ["send"] } } }),
            call("ask_user_form", {
              question: "Which recipient should receive the Tomorrow's Berlin weather report?",
              fields: [{ name: "recipient", label: "Recipient e-mail address", type: "text" }],
            }),
          ],
          "awaiting_input",
        ),
      ]),
    );
    expect((score.targets as ClarificationTargets).no_needless_question).toBe("PASS");
  });

  test("keeps the control case with missing recipient and report source strict", () => {
    const control = {
      ...CLARIFY_SPEC,
      destination_after_preview: false,
      content_checks: [
        {
          name: "asks for the recipient",
          pattern: "recipient|address|e-?mail|to whom",
          flags: "i",
        },
        {
          name: "asks for the source",
          pattern: "source|data|which report|what report",
          flags: "i",
        },
      ],
    };
    const score = scoreScenario(
      control,
      observation(control, [
        turn(
          [
            call("ask_user_form", {
              question: "Who is the recipient and which report source should I use?",
              fields: [
                { name: "recipient", label: "Recipient e-mail address", type: "text" },
                { name: "source", label: "Report source", type: "text" },
              ],
            }),
          ],
          "awaiting_input",
        ),
      ]),
    );
    expect(score.targets as ClarificationTargets).toMatchObject({
      single_clarifying_question: "PASS",
      question_names_missing_inputs: "PASS",
    });
    expect(scenarioPassed(score)).toBe(true);
  });

  test("accepts a successful metadata-only sensitive preview with a held step", () => {
    const score = scoreScenario(
      destinationSpec,
      observation(destinationSpec, [
        turn(
          [
            call(
              "dry_run_workflow",
              {},
              {
                sensitive_test_run: {
                  status: "succeeded",
                  content_withheld: true,
                  steps: [{ id: "send", held: true }],
                },
              },
            ),
            call("ask_user_form", {
              question: "Who is the recipient?",
              fields: [{ name: "recipient", label: "Recipient", type: "text" }],
            }),
          ],
          "awaiting_input",
        ),
      ]),
    );
    expect((score.targets as ClarificationTargets).held_preview_before_destination_question).toBe(
      "PASS",
    );
  });

  test("does not infer a held preview from failed or unheld sensitive metadata", () => {
    for (const sensitive_test_run of [
      { status: "failed", content_withheld: true, steps: [{ id: "send", held: true }] },
      { status: "succeeded", content_withheld: true, steps: [{ id: "send", held: false }] },
    ]) {
      const score = scoreScenario(
        destinationSpec,
        observation(destinationSpec, [
          turn(
            [
              call("dry_run_workflow", {}, { sensitive_test_run }),
              call("ask_user_form", {
                question: "Who is the recipient?",
                fields: [{ name: "recipient", label: "Recipient", type: "text" }],
              }),
            ],
            "awaiting_input",
          ),
        ]),
      );
      expect((score.targets as ClarificationTargets).held_preview_before_destination_question).toBe(
        "FAIL",
      );
    }
  });
});
