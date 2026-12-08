import { expect, mock, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { loginHref } from "@/app/login-href";
import { useOptionalSession } from "@/app/session-context";
import { render, renderInRouter } from "@/components/cockpit/patterns/test-utils";

mock.module("@/app/session", () => ({
  loginHref,
  useSession: () =>
    useOptionalSession() ?? {
      permissions: ["identity:read", "rbac:read"],
      principal: { id: "me" },
      tenant: { origin: "hosted" },
    },
  useSessionUpdate: () => () => {},
}));
const { RolesTab } = await import("./roles-tab");
const { PermissionGroupsSkeleton, PermissionListSkeleton } = await import("./parts");
const { AppSheetSkeleton } = await import("./app-sheet");

test("a pending admin tab draws the table skeleton under its header, no count and no empty line", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, enabled: false } },
  });
  const html = await renderInRouter(
    <QueryClientProvider client={client}>
      <RolesTab action={null} />
    </QueryClientProvider>,
  );
  expect(html).toContain('data-testid="roles-loading"');
  expect(html).toContain('data-testid="roles-summary-loading"');
  expect(html).toContain('data-sk-state="loading"');
  expect(html).toContain("<th");
  expect(html).not.toContain('data-testid="roles-summary"');
  expect(html).not.toContain("roles-empty");
});

test("the app sheet skeleton keeps its six sections with boxed facts", () => {
  const html = render(<AppSheetSkeleton />);
  expect(html.split('data-slot="section"').length - 1).toBe(6);
  expect(html.split('data-shape="box"').length - 1).toBe(6);
});

test("permission skeletons keep the list and group shapes", () => {
  const list = render(<PermissionListSkeleton rows={5} />);
  expect(list).toContain("grid gap-0.5 text-sm");
  expect(list.split("<li").length - 1).toBe(5);
  const groups = render(<PermissionGroupsSkeleton groups={2} />);
  expect(groups).toContain("flex flex-col gap-3");
  expect(groups.split("flex h-8 items-center gap-1.5").length - 1).toBe(2);
});
