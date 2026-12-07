import { describe, expect, test } from "bun:test";
import { cardToGoogleCard } from "@chat-adapter/gchat";
import { cardToBlockKit, type SlackCardElement } from "@chat-adapter/slack/blocks";
import { Card } from "chat";
import { en } from "../../../ui/src/i18n/en.ts";
import { RESULT_SAMPLES } from "../cards/result-samples.ts";
import { formatBytes } from "../catalog/result-detect.ts";
import { CHANNEL_ROWS, resultChildren } from "./result-card.ts";
import { toChatSdkCard } from "./to-chat-sdk-card.ts";

const labels = en.catalog;
const asJson = (value: unknown) => JSON.stringify(value);

describe("resultChildren", () => {
  test("every sample format maps to at least one Chat SDK element", () => {
    for (const payload of Object.values(RESULT_SAMPLES))
      expect(resultChildren(payload, labels).length).toBeGreaterThan(0);
  });

  test("large tables are capped with a row count", () => {
    const children = asJson(resultChildren(RESULT_SAMPLES.table, labels));
    expect(children).toContain(labels.result.rows(CHANNEL_ROWS, 240));
    expect(children).not.toContain("INV-1239");
  });

  test("series become a native chart plus the table", () => {
    const children = resultChildren(RESULT_SAMPLES.series, labels);
    expect(children.map((child) => child.type)).toEqual(["chart", "table"]);
  });

  test("a record shows its headline and labelled values with units", () => {
    const text = asJson(resultChildren(RESULT_SAMPLES.record, labels));
    expect(text).toContain("Leichter Regen");
    expect(text).toContain("Hoechsttemperatur: 6.1 °C");
    expect(text).toContain("Maximale Niederschlagswahrscheinlichkeit: 100 %");
    expect(text).not.toContain("hoechsttemperatur_c");
  });

  test("HTML is shown as code, never as markup", () => {
    const text = asJson(resultChildren(RESULT_SAMPLES.html, labels));
    expect(text).toContain("```html");
    expect(text).toContain(labels.result.html);
  });

  test("files link out only over https", () => {
    expect(asJson(resultChildren(RESULT_SAMPLES.file, labels))).toContain(
      "https://example.com/export.zip",
    );
    expect(asJson(resultChildren(RESULT_SAMPLES.pdf, labels))).not.toContain("data:");
    expect(asJson(resultChildren(RESULT_SAMPLES.file, labels))).toContain("4.5 MB");
  });

  test("sheets render one table per sheet", () => {
    const children = resultChildren(RESULT_SAMPLES.sheets, labels);
    expect(children.filter((child) => child.type === "table")).toHaveLength(2);
  });

  test("Slack and Google Chat accept every mapped result", () => {
    for (const payload of Object.values(RESULT_SAMPLES)) {
      const card = Card({ title: "Result", children: resultChildren(payload, labels) });
      const slackCard: SlackCardElement = JSON.parse(JSON.stringify(card));
      expect(cardToBlockKit(slackCard).length).toBeGreaterThan(0);
      expect(asJson(cardToGoogleCard(card))).toContain("Result");
    }
  });

  test("a result card carries its result into channels", () => {
    const card = toChatSdkCard(
      {
        id: "c1",
        ref: "r1",
        kind: "result",
        title: "Invoices",
        state: "open",
        outcome: "success",
        summary: "240 invoices exported",
        result: RESULT_SAMPLES.csv,
      },
      "slack",
      labels,
    );
    expect(asJson(card)).toContain("Hamburg, Altona");
  });
});

describe("formatBytes", () => {
  test("uses binary units", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(4_718_592, "de-DE")).toBe("4,5 MB");
  });
});
