import { afterEach, expect, mock, setSystemTime, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { loginHref } from "@/app/login-href";
import { useOptionalSession } from "@/app/session-context";
import { renderInRouter } from "@/components/cockpit/patterns/test-utils";

afterEach(() => setSystemTime());

let permissions: string[] = [];
mock.module("@/app/session", () => ({
  loginHref,
  useSession: () => useOptionalSession() ?? { permissions },
  useSessionUpdate: () => () => {},
}));

const { SkillsPage, SourcesPage } = await import("./index");
const { SkillPage } = await import("./skills");
const { KEYS } = await import("./queries");

function seeded(data: [readonly unknown[], unknown][]) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, enabled: false } },
  });
  for (const [key, value] of data) client.setQueryData(key, value);
  return client;
}

async function html(client: QueryClient, element: ReactElement, locale: "de" | "en" = "de") {
  try {
    return await renderInRouter(
      <QueryClientProvider client={client}>{element}</QueryClientProvider>,
      locale,
    );
  } finally {
    client.clear();
  }
}

test("the skills list hides creation without skill:write", async () => {
  permissions = ["skill:read"];
  const skill = {
    id: "s1",
    title: "Tone of voice",
    status: "active",
    applies_to: "both",
    scope: "global",
    category: "writing",
    version: 2,
    body: "# T\n\n- kurz",
    updated_at: "2026-11-20T10:00:00Z",
    created_at: "2026-11-01T10:00:00Z",
  };
  const markup = await html(seeded([[KEYS.skills, { items: [skill], total: 1 }]]), <SkillsPage />);
  expect(markup).toContain("Tone of voice");
  expect(markup).toContain("Aktiv");
  expect(markup).not.toContain('data-testid="kn-skills-create"');
  const list = markup.slice(markup.indexOf('data-slot="collection"'));
  expect(list.indexOf('data-slot="kind-icon"')).toBeGreaterThan(-1);
  expect(list.indexOf('data-slot="kind-icon"')).toBeLessThan(list.indexOf("Tone of voice"));
  expect(list).toMatch(/rounded-full bg-[a-z]+"><\/span>Aktiv/);
  expect(list).not.toContain('data-slot="run-bars"');
});

test("a list cut off at the page cap says only the loaded entries are searched", async () => {
  permissions = ["skill:read"];
  const items = Array.from({ length: 2000 }, (_, i) => ({
    id: `s${i}`,
    title: `Skill ${i}`,
    status: "active",
    applies_to: "both",
    scope: "global",
    category: "writing",
    version: 1,
    body: "",
    updated_at: "2026-11-20T10:00:00Z",
    created_at: "2026-11-01T10:00:00Z",
  }));
  const markup = await html(
    seeded([[KEYS.skills, { items, total: 2001, truncated: true }]]),
    <SkillsPage />,
  );
  expect(markup).toContain('data-testid="kn-list-partial"');
  expect(markup).toContain("2.000 von 2.001");
});

test("pending knowledge lists show the collection skeleton and no zero counts", async () => {
  permissions = ["skill:read", "skill:write", "knowledge:read", "knowledge:write", "file:read"];
  for (const page of [<SkillsPage key="skills" />, <SourcesPage key="sources" />]) {
    const markup = await html(seeded([]), page);
    expect(markup).toContain('data-slot="collection-skeleton"');
    expect(markup).toContain('data-state="loading"');
    expect(markup.replace(/<p hidden=""[^>]*>.*?<\/p>/g, "")).not.toMatch(/>0 \p{L}/u);
    expect(markup).not.toContain('data-slot="run-bars"');
    const list = markup.slice(markup.indexOf('data-slot="collection-skeleton"'));
    expect(list).toContain("size-8 shrink-0 rounded-full");
    expect(list).not.toContain("h-[18px] w-28");
  }
});

test("a pending skill opens on the detail shell skeleton, not on list rows", async () => {
  permissions = ["skill:read"];
  const markup = await html(seeded([]), <SkillPage id="s1" />);
  expect(markup).toContain('data-slot="detail-shell-skeleton"');
  expect(markup).not.toContain('data-slot="list-rows-skeleton"');
  expect(markup).toContain("-ml-3 mb-3");
  expect(markup).toContain("mb-6 flex min-h-10 flex-wrap items-center gap-3");
});

test("bug #1356: Skills table exposes dated usage for the correct record and empty history", async () => {
  permissions = ["skill:read"];
  setSystemTime(new Date("2026-12-11T12:00:00Z"));
  const today = "2026-12-11";
  const yesterday = "2026-12-10";
  const base = {
    status: "active",
    applies_to: "both",
    scope: "global",
    category: "writing",
    version: 1,
    updated_at: `${today}T10:00:00Z`,
    created_at: `${today}T10:00:00Z`,
  };
  const markup = await html(
    seeded([
      [
        KEYS.skills,
        {
          items: [
            {
              ...base,
              id: "used",
              title: "Used skill",
              usage_daily: [
                { date: yesterday, count: 2 },
                { date: today, count: 3 },
              ],
            },
            { ...base, id: "empty", title: "Empty skill", usage_daily: [] },
          ],
          total: 2,
        },
      ],
    ]),
    <SkillsPage />,
    "en",
  );
  expect(markup).toContain("<table");
  for (const header of ["Skill", "Status", "Applies to", "Changed", "Usage · 14 days", "Actions"]) {
    expect(markup).toMatch(new RegExp(`<th[^>]*>${header}</th>`));
  }
  const rows = markup.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/g) ?? [];
  const used = rows.find((row) => row.includes("Used skill")) ?? "";
  const empty = rows.find((row) => row.includes("Empty skill")) ?? "";
  expect(used).toContain(`${yesterday}: 2`);
  expect(used).toContain(`${today}: 3`);
  expect(used.match(/data-usage-date=/g)).toHaveLength(14);
  expect(used).toContain("/skills/used");
  expect(empty).toContain("No usage");
  expect(empty).not.toContain("data-usage-date=");
});
