import { describe, expect, test } from "bun:test";
import type { Conversation } from "@/api/client";
import { render as markup } from "@/components/cockpit/patterns/test-utils";
import { translate } from "@/lib/i18n";
import { ConversationList } from "./conversation-list";

const NOW = new Date("2026-12-05T15:00:00");

const conversation = (id: string, at: string, extra: Partial<Conversation> = {}): Conversation => ({
  id,
  tenant_id: "tenant",
  target_workflow_id: null,
  target_connector_id: null,
  status: "active",
  owner_id: "user",
  model: null,
  title: `Titel ${id}`,
  created_at: at,
  updated_at: at,
  last_activity_at: at,
  ...extra,
});

function render(
  hiddenCount: number,
  showHidden = false,
  conversations: Conversation[] = [],
  pinned: ReadonlySet<string> = new Set(),
  loading = false,
) {
  return markup(
    <ConversationList
      conversations={conversations}
      activeId={null}
      onSelect={() => {}}
      onNew={() => {}}
      search=""
      onSearch={() => {}}
      pinned={pinned}
      onTogglePin={() => {}}
      showHidden={showHidden}
      hiddenCount={hiddenCount}
      onToggleHidden={() => {}}
      labelsFor={() => ({ untitled: "Ohne Titel", excerpt: null })}
      loading={loading}
      now={NOW}
    />,
  );
}

describe("loading", () => {
  test("shows placeholder rows instead of the empty line while the list loads", () => {
    const html = render(0, false, [], new Set(), true);
    expect(html).toContain('data-testid="conversation-list-loading"');
    expect(html).not.toContain('data-testid="conversation-list-empty"');
  });

  test("the placeholder matches the grouped list: a group heading over two-line items", () => {
    const html = render(0, false, [], new Set(), true);
    expect(html).toContain('data-slot="grouped-list-skeleton"');
    expect(html).toContain("rounded-control px-2 py-1.5");
    expect(html).toContain("px-2 pb-1 text-xs font-semibold text-muted-foreground");
    expect(html).not.toContain("px-2 py-2");
  });
});

describe("hidden conversations", () => {
  test("does not offer a hidden list when none exists", () => {
    expect(render(0)).not.toContain('data-testid="conversation-toggle-hidden"');
  });

  test("offers the hidden list with its count when it contains conversations", () => {
    expect(render(3)).toContain('data-testid="conversation-toggle-hidden"');
    expect(render(3)).toContain(translate("de", "chat.hidden.count", { count: 3 }));
  });

  test("keeps a way back after the last hidden conversation is removed", () => {
    const html = render(0, true);
    expect(html).toContain('data-testid="conversation-hidden-empty"');
    expect(html).toContain(translate("de", "chat.hidden.back"));
  });
});

describe("grouped conversations", () => {
  test("pinned and waiting conversations lead, then the days", () => {
    const html = render(
      0,
      false,
      [
        conversation("a", "2026-12-05T09:00:00"),
        conversation("b", "2026-11-20T09:00:00"),
        conversation("c", "2026-11-01T09:00:00", { outcome: "awaiting_you" }),
      ],
      new Set(["b"]),
    );
    const order = (["chat.group.pinned", "chat.group.waiting", "chat.group.today"] as const).map(
      (key) => html.indexOf(`>${translate("de", key)}<`),
    );
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((x, y) => x - y)).toEqual(order);
    expect(html).toContain('data-testid="conversation-item-2-waiting"');
    expect(html).toContain('data-testid="conversation-item-0-title"');
  });

  test("searching offers the search field and the new button", () => {
    const html = render(0);
    expect(html).toContain('data-testid="conversation-search"');
    expect(html).toContain('data-testid="conversation-new"');
    expect(html).toContain('data-testid="conversation-list-empty"');
  });
});
