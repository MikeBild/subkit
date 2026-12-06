import { expect, mock, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { loginHref } from "@/app/login-href";
import { useOptionalSession } from "@/app/session-context";
import { renderInRouter } from "@/components/cockpit/patterns/test-utils";

let permissions: string[] = [];
mock.module("@/app/session", () => ({
  loginHref,
  useSession: () => useOptionalSession() ?? { permissions },
  useSessionUpdate: () => () => {},
}));

const { SkillsPage } = await import("./index");
const { KEYS } = await import("./queries");

function seeded(data: [readonly unknown[], unknown][]) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, enabled: false } },
  });
  for (const [key, value] of data) client.setQueryData(key, value);
  return client;
}

async function html(client: QueryClient, element: ReactElement) {
  try {
    return await renderInRouter(
      <QueryClientProvider client={client}>{element}</QueryClientProvider>,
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
