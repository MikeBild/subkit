import { expect, test } from "bun:test";
import { WorkspaceRecovery } from "@/features/settings/ui/workspace-recovery";
import { render } from "./test-utils";
import { WorkspaceChangedPage } from "./workspace-changed";

test("workspace change retains an explicit reload action", () => {
  const html = render(<WorkspaceChangedPage />);
  expect(html).toContain('data-testid="workspace-changed"');
  expect(html).toContain("<button");
});

test("recovery can load without an authenticated workspace", () => {
  const html = render(
    <WorkspaceRecovery
      state={{ data: undefined, isPending: true }}
      providers={{ data: undefined, error: null }}
      login={{ isPending: false, error: null, mutate() {} }}
      restore={{ isPending: false, error: null, mutate() {} }}
      confirm={false}
      setConfirm={() => {}}
    />,
  );
  expect(html).toContain('aria-label="Wird geladen"');
  expect(html).not.toContain('role="alertdialog"');
});
