import { describe, expect, test } from "bun:test";
import {
  fieldLabel,
  fieldMeaning,
  isRecordLike,
  keyWords,
  recordView,
  schemaFieldTitles,
} from "./record.ts";
import { detectResult } from "./result-detect.ts";

const weather = {
  datum: "2026-12-08",
  wetterlage: "Leichter Regen",
  tiefsttemperatur_c: 0.7,
  hoechsttemperatur_c: 6.1,
  maximale_niederschlagswahrscheinlichkeit_prozent: 100,
};

describe("field labels", () => {
  test("snake, kebab and camel case become capitalized words", () => {
    expect(keyWords("open_issue_count")).toEqual(["open", "issue", "count"]);
    expect(fieldLabel("open_issue_count")).toBe("Open Issue Count");
    expect(fieldLabel("openIssueCount")).toBe("Open Issue Count");
    expect(fieldLabel("last-sync")).toBe("Last Sync");
    expect(fieldLabel("HTTPStatus")).toBe("HTTP Status");
    expect(fieldLabel("customer_id")).toBe("Customer ID");
    expect(fieldLabel("wetterlage")).toBe("Wetterlage");
  });

  test("a key without words stays as it is", () => {
    expect(fieldLabel("__")).toBe("__");
  });
});

describe("units from suffixes", () => {
  test("temperature, percent, money and duration", () => {
    expect(fieldMeaning("hoechsttemperatur_c")).toEqual({
      label: "Hoechsttemperatur",
      format: { unit: "°C" },
    });
    expect(fieldMeaning("temp_celsius").format).toEqual({ unit: "°C" });
    expect(fieldMeaning("rain_prozent").format).toEqual({ format: { style: "percent" } });
    expect(fieldMeaning("rainPercent")).toEqual({
      label: "Rain",
      format: { format: { style: "percent" } },
    });
    expect(fieldMeaning("share_pct").format).toEqual({ format: { style: "percent" } });
    expect(fieldMeaning("total_eur").format).toEqual({
      format: { style: "currency", currency: "EUR" },
    });
    expect(fieldMeaning("total_usd").format).toEqual({
      format: { style: "currency", currency: "USD" },
    });
    expect(fieldMeaning("latency_ms").format).toEqual({ format: { style: "duration" } });
    expect(fieldMeaning("distance_km")).toEqual({ label: "Distance", format: { unit: "km" } });
    expect(fieldMeaning("size_kb").format).toEqual({ unit: "KB" });
  });

  test("a single word is a label, never a unit", () => {
    expect(fieldMeaning("c")).toEqual({ label: "C", format: {} });
    expect(fieldMeaning("ms")).toEqual({ label: "Ms", format: {} });
    expect(fieldMeaning("visits")).toEqual({ label: "Visits", format: {} });
  });
});

describe("record view", () => {
  test("the weather object becomes a headline, three stat tiles and one field", () => {
    const view = recordView(weather);
    expect(view.headline).toEqual({
      key: "wetterlage",
      label: "Wetterlage",
      text: "Leichter Regen",
    });
    expect(view.stats.map((stat) => [stat.label, stat.value, stat.format])).toEqual([
      ["Tiefsttemperatur", 0.7, { unit: "°C" }],
      ["Hoechsttemperatur", 6.1, { unit: "°C" }],
      ["Maximale Niederschlagswahrscheinlichkeit", 100, { format: { style: "percent" } }],
    ]);
    expect(view.fields.map((field) => [field.label, field.value])).toEqual([
      ["Datum", "2026-12-08"],
    ]);
  });

  test("a named title wins over the first sentence; ids are never a headline", () => {
    const view = recordView({ id: "cus_1042", note: "Pays late", name: "Acme GmbH" });
    expect(view.headline?.text).toBe("Acme GmbH");
    expect(recordView({ id: "cus_1042", code: "A-7" }).headline).toBeNull();
  });

  test("at most four numbers become tiles; the rest stay fields", () => {
    const view = recordView({ a: 1, b: 2, c: 3, d: 4, e: 5 });
    expect(view.stats.map((stat) => stat.key)).toEqual(["a", "b", "c", "d"]);
    expect(view.fields.map((field) => field.key)).toEqual(["e"]);
  });

  test("an object without text or numbers keeps every field", () => {
    const view = recordView({ active: true, since: "2024-03-01", notes: null });
    expect(view.headline).toBeNull();
    expect(view.stats).toEqual([]);
    expect(view.fields.map((field) => field.label)).toEqual(["Active", "Since", "Notes"]);
  });
});

describe("record detection", () => {
  test("a mostly flat object is a record, a mostly nested one stays a tree", () => {
    expect(isRecordLike(weather)).toBe(true);
    expect(isRecordLike({ id: 1, nested: { a: [1, 2] } })).toBe(false);
    expect(isRecordLike({})).toBe(false);
    expect(detectResult({ data: weather }).format).toBe("record");
    expect(detectResult({ data: JSON.stringify(weather) }).format).toBe("record");
    expect(detectResult({ data: { id: 1, nested: { a: [1, 2] } } }).format).toBe("json");
  });
});

describe("field titles from the output schema", () => {
  const HIGH_DE = "H\u00f6chsttemperatur";
  const schema = {
    type: "object",
    properties: {
      hoechsttemperatur_c: { type: "number", title: "Max temperature", "x-title": { de: HIGH_DE } },
      tiefsttemperatur_c: { type: "number", title: "Tiefsttemperatur" },
      wetterlage: { type: "string", description: "Wetterlage" },
      notiz: {
        type: "string",
        description: "A long explanation of what this field holds in detail.",
      },
      datum: { type: "string" },
    },
  };

  test("the title in the person's language wins, then the title, then a short description", () => {
    expect(schemaFieldTitles(schema, "de")).toEqual({
      hoechsttemperatur_c: HIGH_DE,
      tiefsttemperatur_c: "Tiefsttemperatur",
      wetterlage: "Wetterlage",
    });
    expect(schemaFieldTitles(schema, "en").hoechsttemperatur_c).toBe("Max temperature");
  });

  test("a list schema reads the titles of its items", () => {
    expect(schemaFieldTitles({ type: "array", items: schema }, "de").tiefsttemperatur_c).toBe(
      "Tiefsttemperatur",
    );
  });

  test("no schema or a schema without titles gives no titles", () => {
    expect(schemaFieldTitles(null, "de")).toEqual({});
    expect(schemaFieldTitles({ type: "string" }, "en")).toEqual({});
  });

  test("a record uses the declared title and keeps the unit inferred from the key", () => {
    const view = recordView(weather, schemaFieldTitles(schema, "de"));
    const high = view.stats.find((stat) => stat.key === "hoechsttemperatur_c");
    expect(high?.label).toBe(HIGH_DE);
    expect(high?.format.unit).toBe("\u00b0C");
    expect(
      view.stats.find((stat) => stat.key === "maximale_niederschlagswahrscheinlichkeit_prozent")
        ?.label,
    ).toBe("Maximale Niederschlagswahrscheinlichkeit");
  });
});
