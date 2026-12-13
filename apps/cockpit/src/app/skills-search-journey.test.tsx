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

for (const installation of [true, false])
  isolated(
    `bug #1327: body search retains ${installation ? "installation" : "plain"} context through collection interactions`,
    async () => {
      const requests: URL[] = [];
      const app = await mount("/skills", {
        locale: "en",
        installation,
        permissions: ["skill:read"],
        routes: {
          "/v1/skills": (url) => {
            requests.push(url);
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
      const search =
        app.dom.window.document.querySelector<HTMLInputElement>('input[type="search"]');
      expect(search).not.toBeNull();
      if (!search) return;
      for (const q of ["M", "Mo", "Montréal"]) {
        await app.fillElement(search, q);
        app.at("/skills");
        expect(new URL(app.dom.window.location.href).searchParams.get("q")).toBe(q);
        expect(requests.some((url) => url.searchParams.get("q") === q)).toBe(true);
      }
      app.at("/skills");
      expect(app.text()).toContain(first.title);
      expect(app.text()).not.toContain(second.title);
      await app.fillElement(search, "");
      app.at("/skills");
      await app.clickText("Finance1");
      app.at("/skills");
      await app.fillElement(search, "Montréal");
      app.at("/skills");
      expect(app.text()).not.toContain(first.title);
      await app.clickText("Writing1");
      app.at("/skills");
      expect(app.text()).toContain(first.title);
      await app.fillElement(search, "");
      app.at("/skills");
      expect(app.text()).toContain(first.title);
      expect(app.text()).not.toContain(second.title);
      await app.clickText("All2");
      await app.clickText("Status");
      app.at("/skills");
      expect(app.text()).toContain("Active");
      expect(app.text()).toContain("Draft");
      expect(app.text()).toContain(second.title);
      await app.fillElement(search, "absent");
      expect(app.text()).not.toContain(first.title);
      expect(app.text()).not.toContain(second.title);
      await app.fillElement(search, "Montréal");
      app.at("/skills");
      await app.clickText(first.title);
      app.at(`/skills/${first.id}`);
      expect(app.text()).toContain(first.body);
      expect(
        requests.every(
          (url) =>
            url.pathname ===
            (installation
              ? "/cockpit/i/7c1e2a90-3b4d-4f5e-8a6b-0c9d8e7f6a5b/api/v1/skills"
              : "/v1/skills"),
        ),
      ).toBe(true);
    },
  );
