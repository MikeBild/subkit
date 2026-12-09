import { expect, test } from "bun:test";
import {
  FIELD_WORDS,
  fieldTitle,
  humanizeFieldKey,
  isMachineKey,
  titledFormInput,
} from "./field-titles.ts";

test("a raw key becomes a title in the workspace language", () => {
  expect(humanizeFieldKey("recipient_email", "de")).toBe(
    `${FIELD_WORDS.de.recipient}-${FIELD_WORDS.de.email}`,
  );
  expect(humanizeFieldKey("recipient_email", "en")).toBe("Recipient email");
  expect(humanizeFieldKey("dueDate", "en")).toBe("Due date");
  expect(humanizeFieldKey("api_url", "en")).toBe("API URL");
});

test("a human label stays, a machine label or a missing one is derived", () => {
  expect(isMachineKey("recipient_email")).toBe(true);
  expect(isMachineKey("senderName")).toBe(true);
  expect(isMachineKey("Website")).toBe(false);
  expect(fieldTitle({ name: "site", label: "Website" }, "de")).toBe("Website");
  expect(fieldTitle({ name: "report_date", label: "report_date" }, "en")).toBe("Report date");
  expect(fieldTitle({ name: "report_date" }, "de")).toBe(
    `${FIELD_WORDS.de.report}-${FIELD_WORDS.de.date}`,
  );
});

test("every field of a form input gets a title and nothing else changes", () => {
  const input = {
    question: "Q",
    fields: [
      { name: "recipient_email", label: "recipient_email", type: "text" },
      { name: "site", label: "Website", type: "text", required: true },
    ],
  };
  const titled = titledFormInput(input, "en") as typeof input;
  expect(titled.fields.map((field) => field.label)).toEqual(["Recipient email", "Website"]);
  expect(titled.fields[1]).toEqual(input.fields[1] as (typeof input.fields)[number]);
  expect(titled.question).toBe("Q");
  expect(titledFormInput("not a form", "de")).toBe("not a form");
  expect(titledFormInput({ question: "Q" }, "de")).toEqual({ question: "Q" });
});

test("both languages know the same words", () => {
  expect(Object.keys(FIELD_WORDS.de).sort()).toEqual(Object.keys(FIELD_WORDS.en).sort());
});
