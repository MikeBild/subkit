import { expect } from "bun:test";
import { journeys, mount } from "./journey-fixtures";

const isolated = journeys(import.meta.path);
const first = {
  id: "11111111-1111-4111-8111-111111111111",
  title: "Alpine guidance",
  body: "Use Montréal for the regional example.",
  category: "writing",
  status: "active",
  scope: "global",
  applies_to: "both",
  version: 1,
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-01T10:00:00Z",
};
const second = {
  ...first,
  id: "22222222-2222-4222-8222-222222222222",
  title: "Invoice guidance",
  body: "Use a receipt number.",
  category: "finance",
  status: "draft",
};

isolated(
  "bug #1327: body-only matches survive collection search, filters, grouping and clearing",
  async () => {
    const app = await mount("/skills", {
      locale: "en",
      permissions: ["skill:read"],
      routes: {
        "/v1/skills": (url) => {
          const q = url.searchParams.get("q");
          const records = q === "Montréal" ? [first] : q === "absent" ? [] : [first, second];
          return {
            items: records.map(({ body: _body, ...summary }) => summary),
            total: records.length,
          };
        },
        [`/v1/skills/${first.id}`]: () => first,
      },
    });
    const search = app.dom.window.document.querySelector<HTMLInputElement>('input[type="search"]');
    expect(search).not.toBeNull();
    if (!search) return;
    await app.fillElement(search, "Montréal");
    expect(app.text()).toContain(first.title);
    expect(app.text()).not.toContain(second.title);
    await app.fillElement(search, "");
    await app.clickText("Finance1");
    await app.fillElement(search, "Montréal");
    expect(app.text()).not.toContain(first.title);
    await app.clickText("Writing1");
    expect(app.text()).toContain(first.title);
    await app.fillElement(search, "");
    expect(app.text()).toContain(first.title);
    expect(app.text()).not.toContain(second.title);
    await app.clickText("All2");
    await app.clickText("Status");
    expect(app.text()).toContain("Active");
    expect(app.text()).toContain("Draft");
    expect(app.text()).toContain(second.title);
    await app.fillElement(search, "absent");
    expect(app.text()).not.toContain(first.title);
    expect(app.text()).not.toContain(second.title);
    await app.fillElement(search, "Montréal");
    await app.clickText(first.title);
    app.at(`/skills/${first.id}`);
    expect(app.text()).toContain(first.body);
  },
);
