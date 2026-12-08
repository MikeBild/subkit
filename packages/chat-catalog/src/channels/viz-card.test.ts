import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { cardToGoogleCard } from "@chat-adapter/gchat";
import { type SlackCardElement, cardToBlockKit as slackBlocks } from "@chat-adapter/slack/blocks";
import { createTelegramAdapter } from "@chat-adapter/telegram";
import { Card, type CardChild, type CardElement } from "chat";
import { de } from "../../../ui/src/i18n/de.ts";
import { en } from "../../../ui/src/i18n/en.ts";
import { VIZ_SAMPLES } from "../../../ui/src/test/viz-samples.ts";
import { SAMPLE_CARDS } from "../cards/samples.ts";
import { SAMPLE_DASHBOARD } from "../cards/viz-samples.ts";
import type { ChartData } from "../catalog/chart.ts";
import { toChatSdkCard } from "./to-chat-sdk-card.ts";
import {
  CHANNEL_CHART_TITLE,
  CHANNEL_VIZ_ROWS,
  chartChildren,
  dashboardChildren,
  graphChildren,
  meterChildren,
  statChildren,
} from "./viz-card.ts";

const labels = en.catalog;
const requests: { text: string }[] = [];
const realFetch = globalThis.fetch;

beforeAll(() => {
  globalThis.fetch = Object.assign(
    async (_url: string | URL | Request, init?: RequestInit) => {
      if (typeof init?.body === "string") requests.push(JSON.parse(init.body));
      return Response.json({
        ok: true,
        result: { message_id: 1, date: 0, chat: { id: 5, type: "private" }, text: "" },
      });
    },
    { preconnect: realFetch.preconnect },
  );
});
afterAll(() => {
  globalThis.fetch = realFetch;
});

const card = (children: CardChild[]): CardElement => Card({ title: "Report", children });
const slack = (element: CardElement) =>
  JSON.stringify(slackBlocks(JSON.parse(JSON.stringify(element)) as SlackCardElement));
const gchat = (element: CardElement) => JSON.stringify(cardToGoogleCard(element));
async function telegram(element: CardElement): Promise<string> {
  const adapter = createTelegramAdapter({
    botToken: "t",
    mode: "webhook",
    secretToken: "t",
    userName: "bot",
  });
  requests.length = 0;
  await adapter.postMessage("telegram:5", { card: element });
  return requests[0]?.text ?? "";
}
const kinds = (children: CardChild[]) => children.map((child) => child.type);

describe("charts on channels", () => {
  test("Chat SDK chart types stay native charts", () => {
    for (const spec of [VIZ_SAMPLES.bar, VIZ_SAMPLES.line, VIZ_SAMPLES.area, VIZ_SAMPLES.pie])
      expect(kinds(chartChildren(spec, labels))).toEqual(["chart"]);
  });

  test("types the SDK lacks map to the nearest native chart", () => {
    const type = (spec: ChartData) => {
      const [first] = chartChildren(spec, labels);
      return first?.type === "chart" ? first.chart.type : first?.type;
    };
    expect(type(VIZ_SAMPLES.donut)).toBe("pie");
    expect(type(VIZ_SAMPLES.combo)).toBe("bar");
    expect(type(VIZ_SAMPLES.stacked)).toBe("bar");
    expect(type(VIZ_SAMPLES.histogram)).toBe("bar");
    expect(type(VIZ_SAMPLES.funnel)).toBe("bar");
  });

  test("scatter, calendar and heatmap become clipped tables", () => {
    for (const spec of [VIZ_SAMPLES.scatter, VIZ_SAMPLES.calendar, VIZ_SAMPLES.heatmap]) {
      const [heading, first, note] = chartChildren(spec, labels);
      expect(heading?.type).toBe("text");
      expect(first?.type).toBe("table");
      if (first?.type === "table") {
        expect(first.rows.length).toBeLessThanOrEqual(CHANNEL_VIZ_ROWS);
        expect(first.headers.length).toBeLessThanOrEqual(8);
      }
      if (spec.type !== "heatmap") expect(note?.type).toBe("text");
    }
  });

  test("titles fit Slack and ISO dates read by locale", () => {
    const long = { ...VIZ_SAMPLES.line, title: "x".repeat(80) };
    const [chart] = chartChildren(long, labels);
    expect(chart?.type === "chart" && chart.title.length).toBe(CHANNEL_CHART_TITLE);
    const [german] = chartChildren(VIZ_SAMPLES.line, de.catalog);
    expect(JSON.stringify(german)).toContain("7. Sept.");
    expect(JSON.stringify(german)).not.toContain("2026-09-07");
  });

  test("every chart type renders on Slack, Google Chat and Telegram", async () => {
    for (const spec of Object.values(VIZ_SAMPLES)) {
      const element = card(chartChildren(spec, labels));
      expect(slack(element).length).toBeGreaterThan(20);
      expect(gchat(element)).toContain("Report");
      expect((await telegram(element)).length).toBeGreaterThan(0);
    }
  });
});

describe("figures on channels", () => {
  test("stats become fields with formatted value and change", () => {
    const [fields] = statChildren(
      [
        {
          label: "Cost",
          value: 42.5,
          previous: 50,
          good: "down",
          format: { style: "currency", currency: "EUR" },
        },
      ],
      de.catalog,
    );
    const text = JSON.stringify(fields).replace(/\\u00a0| /g, " ");
    expect(text).toContain("42,50 €");
    expect(text).toContain("▼ 15 %");
  });

  test("meters name the level, not only a colour", () => {
    const [line] = meterChildren([{ label: "Storage", value: 5.2, max: 5, unit: "GB" }], labels);
    expect(JSON.stringify(line)).toContain("At limit");
    expect(JSON.stringify(line)).toContain("✗");
  });

  test("graphs become one line per node with their edges", () => {
    const children = graphChildren(
      {
        nodes: [
          { id: "a", label: "Draft" },
          { id: "b", label: "Live", status: "done" },
        ],
        edges: [{ from: "a", to: "b", label: "publish" }],
      },
      "States",
      labels,
    );
    expect(JSON.stringify(children)).toContain("Draft: → Live (publish)");
    expect(JSON.stringify(children)).toContain("Live ✓: no links");
  });

  test("a dashboard keeps its tiles in order on every channel", async () => {
    const children = dashboardChildren(SAMPLE_DASHBOARD, labels);
    expect(kinds(children)[0]).toBe("text");
    expect(kinds(children)).toContain("fields");
    expect(kinds(children)).toContain("chart");
    expect(kinds(children)).toContain("table");
    const element = card(children);
    expect(slack(element)).toContain("Week 49");
    expect(gchat(element)).toContain("Request routing");
    expect(await telegram(element)).toContain("Runs today");
  });

  test("a result card carries its report to the channels", () => {
    const result = { ...SAMPLE_CARDS.result, report: SAMPLE_DASHBOARD };
    expect(slack(toChatSdkCard(result, "slack", labels))).toContain("Week 49");
    expect(gchat(toChatSdkCard(result, "gchat", labels))).toContain("Week 49");
  });
});
