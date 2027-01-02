import { expect } from "bun:test";
import { journeys, mount } from "./journey-fixtures";

const isolated = journeys(import.meta.path);

const file = (index: number, filename: string, category: string) => ({
  id: `${index}1111111-1111-4111-8111-111111111111`,
  filename,
  content_type: "text/plain",
  size_bytes: 12,
  status: "ready",
  slug: filename,
  category,
  version: 1,
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-01T10:00:00Z",
});
const FILES = [
  file(1, "route-plan.txt", "dispatch"),
  file(2, "invoice-note.txt", "finance"),
  file(3, "contract-note.txt", "legal"),
];

async function openLate(filter: string) {
  let arrive = () => {};
  const late = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  const app = await mount(`/files?filter=${filter}`, {
    locale: "en",
    permissions: ["file:read"],
    routes: {
      "/v1/files": async () => {
        await late;
        return { items: FILES, total: FILES.length };
      },
    },
  });
  expect(app.text()).not.toContain("route-plan.txt");
  arrive();
  await app.settle(60);
  const pressed = [
    ...app.dom.window.document.querySelectorAll('[data-slot="collection"] [aria-pressed="true"]'),
  ].map((chip) => chip.textContent ?? "");
  const kept = new URL(app.dom.window.location.href).searchParams.get("filter");
  return { app, pressed, kept };
}

isolated("Files › an address with a category filter keeps it while the files load", async () => {
  const { app, pressed, kept } = await openLate("category-dispatch");
  expect(app.text()).toContain("route-plan.txt");
  expect(app.text()).not.toContain("invoice-note.txt");
  expect(pressed.join(" ")).toContain("Dispatch");
  expect(kept).toBe("category-dispatch");
});

isolated("Files › a category that does not exist shows every file after loading", async () => {
  const { app, pressed } = await openLate("category-gone");
  for (const { filename } of FILES) expect(app.text()).toContain(filename);
  expect(pressed.join(" ")).toContain(app.t("common.all"));
});
