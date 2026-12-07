import { describe, expect, test } from "bun:test";
import { destinationQuestionBeforePreview } from "./destination-first.ts";

const MAIL_REQUEST = "schick mir jeden Morgen das Wetter per Mail";

const recipientForm = {
  question: "An welche E-Mail-Adresse soll der Wetterbericht gehen?",
  fields: [{ name: "recipient_email", label: "Empfänger-E-Mail", type: "text", required: true }],
};

describe("destinationQuestionBeforePreview", () => {
  test("a recipient question before the first preview of a creation request is refused", () => {
    const refusal = destinationQuestionBeforePreview({
      tool: "ask_user_form",
      input: recipientForm,
      userMessage: MAIL_REQUEST,
      previewed: false,
    });
    expect(refusal?.ok).toBe(false);
    expect(refusal && !refusal.ok ? refusal.error_code : null).toBe(
      "destination_question_before_preview",
    );
    expect(refusal && !refusal.ok ? refusal.message : "").toContain("dry_run_workflow");
    expect(
      destinationQuestionBeforePreview({
        tool: "ask_user_text",
        input: { question: "An wen soll die Mail gehen? Bitte nenne die Empfänger-Adresse." },
        userMessage: "erstelle mir einen Agenten, der mir jeden Morgen das Wetter mailt",
        previewed: false,
      }),
    ).not.toBeNull();
  });

  test("after the preview the result card may ask for the recipient", () => {
    expect(
      destinationQuestionBeforePreview({
        tool: "ask_user_form",
        input: recipientForm,
        userMessage: MAIL_REQUEST,
        previewed: true,
      }),
    ).toBeNull();
  });

  test("secrets, logins, typed example addresses and non-creation requests stay untouched", () => {
    expect(
      destinationQuestionBeforePreview({
        tool: "ask_user_form",
        input: {
          question: "Bitte gib den API-Schlüssel ein.",
          fields: [{ name: "token", label: "API-Schlüssel", type: "password", sensitive: true }],
        },
        userMessage: MAIL_REQUEST,
        previewed: false,
      }),
    ).toBeNull();
    expect(
      destinationQuestionBeforePreview({
        tool: "ask_user_form",
        input: recipientForm,
        userMessage: "schick mir jeden Morgen das Wetter per Mail an test@example.com",
        previewed: false,
      }),
    ).toBeNull();
    expect(
      destinationQuestionBeforePreview({
        tool: "ask_user_form",
        input: recipientForm,
        userMessage: "wie funktioniert der Mailversand?",
        previewed: false,
      }),
    ).toBeNull();
    expect(
      destinationQuestionBeforePreview({
        tool: "ask_user_form",
        input: recipientForm,
        userMessage: null,
        previewed: false,
      }),
    ).toBeNull();
  });
});
