import { describe, expect, test } from "bun:test";
import { describeUnsetWriteInputs, unsetWriteInputs } from "./run-input.ts";

const weatherMail = (extra: Record<string, unknown> = {}) => ({
  name: "morning-weather-mail",
  trigger: { kind: "schedule", cron: "0 7 * * *", tz: "Europe/Berlin" },
  input_schema: {
    type: "object",
    properties: { recipient: { type: "string", format: "email" } },
  },
  steps: [
    {
      id: "weather",
      kind: "request",
      method: "GET",
      url: "https://api.open-meteo.com/v1/forecast?city=${input.city}",
    },
    {
      id: "send",
      kind: "request",
      method: "POST",
      url: "https://api.mail.test/send",
      body: { to: "${input.recipient}", text: "${scope.weather.data.text}" },
    },
  ],
  ...extra,
});

describe("unsetWriteInputs", () => {
  test("a write step that sends to an input without a value is reported", () => {
    expect(unsetWriteInputs(weatherMail(), {})).toEqual([{ step_id: "send", input: "recipient" }]);
  });

  test("a supplied value, a schema default or a read step is not reported", () => {
    expect(unsetWriteInputs(weatherMail(), { recipient: "anna@firma.de" })).toEqual([]);
    expect(
      unsetWriteInputs(
        weatherMail({
          input_schema: {
            type: "object",
            properties: { recipient: { type: "string", default: "anna@firma.de" } },
          },
        }),
        {},
      ),
    ).toEqual([]);
    expect(
      unsetWriteInputs(
        weatherMail({ steps: [weatherMail().steps[0]] as unknown as Record<string, unknown>[] }),
        {},
      ),
    ).toEqual([]);
  });

  test("a literal recipient needs no input", () => {
    const literal = weatherMail({
      steps: [
        {
          id: "send",
          kind: "request",
          method: "POST",
          url: "https://api.mail.test/send",
          body: { to: "anna@firma.de" },
        },
      ],
    });
    expect(unsetWriteInputs(literal, {})).toEqual([]);
  });

  test("the description names the step and the input", () => {
    const text = describeUnsetWriteInputs([{ step_id: "send", input: "recipient" }]);
    expect(text).toContain("`send`");
    expect(text).toContain("`recipient`");
  });
});
