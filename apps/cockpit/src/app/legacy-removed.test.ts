import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(import.meta.dir, "../../../..");

const REMOVED_FILES = [
  "apps/cockpit/src/app/side-panel.tsx",
  "apps/cockpit/src/app/side-panel-model.ts",
  "apps/cockpit/src/app/side-panel-chat.ts",
  "apps/cockpit/src/app/side-panel-chat-model.ts",
  "apps/cockpit/src/app/shell-header.tsx",
  "apps/cockpit/src/app/pause-menu.tsx",
  "apps/cockpit/src/components/cockpit/patterns/side-details.tsx",
  "apps/cockpit/src/components/ai-elements/shimmer.tsx",
  "apps/cockpit/src/features/settings/ui/workspace-menu.tsx",
  "apps/cockpit/src/features/settings/start-layout-rows.tsx",
  "apps/cockpit/src/lib/start-layout.ts",
  "apps/cockpit/src/features/chat/hooks/workspace.ts",
  "apps/cockpit/src/features/chat/ui/context-dock.tsx",
  "apps/cockpit/src/features/chat/ui/list-panel.tsx",
  "packages/ui/src/organisms/sidebar.tsx",
  "packages/ui/src/organisms/sidebar.stories.tsx",
  "packages/ui/src/hooks/use-mobile.ts",
  "apps/cockpit/src/components/cockpit/patterns/timeline.tsx",
  "apps/cockpit/src/features/audit/model/audit-action-backlog.ts",
  "apps/cockpit/src/components/cockpit/patterns/chip-filter.tsx",
  "apps/cockpit/src/features/settings/ui/settings-frame.tsx",
  "apps/cockpit/src/components/cockpit/patterns/list-kit.tsx",
  "apps/cockpit/src/components/cockpit/patterns/markdown-editor.tsx",
  "apps/cockpit/src/components/cockpit/patterns/meter.ts",
  "apps/cockpit/src/features/knowledge/hooks/use-source-columns.ts",
  "apps/cockpit/src/features/usage/chart.tsx",
  "apps/cockpit/src/components/cockpit/patterns/data-table.tsx",
  "apps/cockpit/src/components/cockpit/patterns/table-grouping.ts",
  "apps/cockpit/src/components/cockpit/patterns/table-selection.ts",
  "apps/cockpit/src/components/cockpit/patterns/column-toggle-claim.tsx",
  "apps/cockpit/src/components/cockpit/patterns/row-motion.ts",
  "apps/cockpit/src/components/cockpit/list-table.tsx",
  "apps/cockpit/src/lib/infinite-scroll.ts",
] as const;

const REMOVED_IMPORTS = [
  "@/app/side-panel",
  "@/app/shell-header",
  "@/app/pause-menu",
  "@/lib/start-layout",
  "@ui/organisms/sidebar",
  "@ui/hooks/use-mobile",
  "@/components/ai-elements/shimmer",
  "patterns/side-details",
  "settings/ui/workspace-menu",
  "patterns/timeline",
  "model/audit-action-backlog",
  "patterns/chip-filter",
  "settings/ui/settings-frame",
  "patterns/list-kit",
  "patterns/markdown-editor",
  "patterns/meter",
  "hooks/use-source-columns",
  "usage/chart",
  "patterns/data-table",
  "patterns/table-grouping",
  "patterns/table-selection",
  "patterns/column-toggle-claim",
  "patterns/row-motion",
  "cockpit/list-table",
  "@/lib/infinite-scroll",
  "@tanstack/react-table",
] as const;

const REMOVED_NAMES = [
  "SidebarProvider",
  "SidebarInset",
  "useSidebar",
  "SidePanel",
  "SideDetails",
  "useShowSideDetails",
  "useSideDetailsAvailable",
  "visibleSidebarNavigation",
  "StartLayoutRows",
  "WorkspaceMenu",
  "useChatWorkspace",
  "useContextDock",
  "ChatContextDock",
  "ChatContextSheet",
  "ChatListPanel",
  "SettingsAreaFrame",
  "ChipFilter",
  "UNNAMED_AUDIT_ACTIONS",
  "ListToolbar",
  "useListState",
  "useColumnChoice",
  "GroupAttentionBadge",
  "visibleSources",
  "sourceGroupKey",
  "filterCards",
  "groupCards",
  "OriginChartSvg",
  "OriginChartTable",
  "CockpitColumn",
  "CockpitTableFeatures",
  "ListTable",
  "AdminTable",
  "ColumnToggleScope",
  "useColumnToggleClaim",
] as const;

const SCANNED = ["apps/cockpit/src", "packages/ui/src"] as const;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const file = join(dir, name);
    if (statSync(file).isDirectory()) return name === "node_modules" ? [] : files(file);
    return /\.tsx?$/.test(name) ? [file] : [];
  });
}

const self = relative(ROOT, import.meta.path);
const sources = SCANNED.flatMap((dir) => files(join(ROOT, dir)))
  .filter((file) => relative(ROOT, file) !== self)
  .map((file) => ({ file: relative(ROOT, file), text: readFileSync(file, "utf8") }));

describe("legacy shell removed", () => {
  test("the old sidebar, side panel, header and start layout files are gone", () => {
    expect(REMOVED_FILES.filter((file) => existsSync(join(ROOT, file)))).toEqual([]);
  });

  test("no source imports a removed module", () => {
    const found = sources.flatMap(({ file, text }) =>
      REMOVED_IMPORTS.filter((path) => text.includes(`${path}"`)).map(
        (path) => `${file} -> ${path}`,
      ),
    );
    expect(found).toEqual([]);
  });

  test("no source names a removed component or hook", () => {
    const found = sources.flatMap(({ file, text }) =>
      REMOVED_NAMES.filter((name) => new RegExp(`\\b${name}\\b`).test(text)).map(
        (name) => `${file}: ${name}`,
      ),
    );
    expect(found).toEqual([]);
  });

  test("the shell is the shared AppShell template with its rail", () => {
    const shell = readFileSync(join(ROOT, "apps/cockpit/src/app/shell.tsx"), "utf8");
    expect(shell).toContain('from "@ui/templates/app-shell"');
    expect(shell).toContain("<AppRail");
    expect(shell).toContain("<ShellPalette");
    expect(shell).toContain("<ShellDock");
  });
});

const REMOVED_PAGES = [
  "apps/cockpit/src/features/catalog/ui/catalog-grouping.tsx",
  "apps/cockpit/src/features/tasks/ui/tasks-list.tsx",
  "apps/cockpit/src/pages/catalog.tsx",
  "apps/cockpit/src/pages/overview.tsx",
  "apps/cockpit/src/pages/tasks.tsx",
].sort();

const REMOVED_EXPORTS = [
  ["apps/cockpit/src/features/knowledge/inbox.tsx", "export function InboxPage("],
  ["apps/cockpit/src/features/tasks/index.ts", "TasksPage"],
] as const;

describe("legacy pages stay removed", () => {
  test.each(REMOVED_PAGES)("%s is gone", (file) => {
    expect(existsSync(join(ROOT, file))).toBe(false);
  });

  test.each(REMOVED_EXPORTS)("%s no longer holds %s", (file, symbol) => {
    expect(readFileSync(join(ROOT, file), "utf8")).not.toContain(symbol);
  });
});
