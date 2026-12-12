import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { SETTING_AREAS, settingNavigation } from "@/features/settings/model/settings-areas";
import { de, render, visibleMarkup } from "@/features/settings/model/settings-fixtures";
import { type SettingItem, settingAppliesToShown } from "@/features/settings/model/settings-model";
import { SettingsRestartOffer } from "@/features/settings/ui/settings-restart";
import {
  SettingEnumSelect,
  SettingItemRow,
  SettingNumberInput,
  SettingSecretControl,
  SettingsAttentionLine,
  SettingsSection,
  SettingsSectionNav,
  SettingsSummary,
  settingRowNotes,
} from "@/features/settings/ui/settings-rows";

const ALL_SECTIONS = SETTING_AREAS.flatMap((group) => group.sections);

describe("the section list", () => {
  const html = render(
    <SettingsSectionNav
      nav={settingNavigation(ALL_SECTIONS)}
      current="tokens"
      hits={null}
      drafts={new Set(["llm"])}
      onOpen={() => {}}
    />,
  );

  test("is a list of links under group headings, never a tab strip", () => {
    expect(html).not.toContain('role="tablist"');
    expect(html).not.toContain('role="tab"');
    for (const group of settingNavigation(ALL_SECTIONS))
      expect(html).toContain(de(group.label).replaceAll("&", "&amp;"));
    for (const section of ALL_SECTIONS)
      expect(html).toContain(`data-testid="settings-section-link-${section}"`);
  });

  test("carries no counters", () => {
    expect(html).not.toMatch(/tabular-nums/);
  });

  test("marks the open section and a section with unsaved values", () => {
    expect(html).toMatch(/aria-current="page"[^>]*data-testid="settings-section-link-tokens"/);
    expect(html).toContain('data-testid="settings-section-draft-llm"');
    expect(html).not.toContain('data-testid="settings-section-draft-tokens"');
  });

  test("a search keeps every section and dims those without a hit", () => {
    const searched = render(
      <SettingsSectionNav
        nav={settingNavigation(ALL_SECTIONS)}
        current={null}
        hits={new Set(["tokens"])}
        drafts={new Set()}
        onOpen={() => {}}
      />,
    );
    for (const section of ALL_SECTIONS)
      expect(searched).toContain(`data-testid="settings-section-link-${section}"`);
    expect(searched).toMatch(/data-dimmed="true"[^>]*data-testid="settings-section-link-llm"/);
    expect(searched).not.toMatch(
      /data-dimmed="true"[^>]*data-testid="settings-section-link-tokens"/,
    );
  });

  test("the page renders no tabs for its sections", () => {
    const source = readFileSync(resolve(import.meta.dir, "settings.tsx"), "utf8");
    expect(source).not.toMatch(/@\/components\/ui\/tabs|<Tabs|TabsTrigger|role="tablist"/);
  });
});

describe("the status line", () => {
  test("is absent when nothing waits", () => {
    expect(render(<SettingsAttentionLine attention={null} onOpenLeaf={() => {}} />)).toBe("");
  });

  test("names the setting waiting for a restart and links to it", () => {
    const html = render(
      <SettingsAttentionLine
        attention={{ restart: ["auth.providers"], notActivated: false }}
        onOpenLeaf={() => {}}
      />,
    );
    expect(html).toContain(de("settings.attention.restart"));
    expect(html).toContain('href="/cockpit/settings?leaf=auth.providers"');
    expect(html).toContain(de("settings.leaf.auth.providers" as Parameters<typeof de>[0]));
    expect(html).not.toContain(de("settings.attention.notActivated"));
  });

  test("a server setting waiting for a restart is named by its path, without a dead link", () => {
    const html = render(
      <SettingsAttentionLine
        attention={{ restart: ["server.port"], notActivated: false }}
        onOpenLeaf={() => {}}
      />,
    );
    expect(html).toContain(de("settings.attention.restart"));
    expect(html).toContain('data-testid="settings-pending-restart-server"');
    expect(html).toContain("server.port");
    expect(html).not.toContain("leaf=server.port");
  });

  test("offers the restart by what the reader may do and whether a supervisor exists", () => {
    const line = (offer: "restart" | "manual" | "ask_admin") =>
      render(
        <SettingsAttentionLine
          attention={{ restart: ["server.port"], notActivated: false }}
          onOpenLeaf={() => {}}
          restartOffer={<SettingsRestartOffer offer={offer} onRestart={() => {}} />}
        />,
      );
    const button = line("restart");
    expect(button).toContain('data-testid="settings-restart-now"');
    expect(button).toContain(de("settings.restartNow.button"));
    expect(button).not.toContain(de("settings.restartNow.askAdmin"));

    const manual = line("manual");
    expect(manual).not.toContain('data-testid="settings-restart-now"');
    expect(manual).toContain('data-testid="settings-restart-manual"');
    expect(visibleMarkup(manual)).not.toContain("systemctl restart subkit-engine");
    expect(manual).toContain("systemctl restart subkit-engine");
    expect(de("settings.restartNow.manual")).toContain("systemctl restart subkit-engine");

    const ask = line("ask_admin");
    expect(ask).not.toContain('data-testid="settings-restart-now"');
    expect(ask).toContain(de("settings.restartNow.askAdmin"));
  });

  test("links a change that did not activate into the audit trail", () => {
    const html = render(
      <SettingsAttentionLine
        attention={{ restart: [], notActivated: true }}
        onOpenLeaf={() => {}}
      />,
    );
    expect(html).toContain(de("settings.attention.notActivated"));
    expect(html).toContain('href="/cockpit/audit?resource_type=settings"');
  });

  test("the page has no status tiles", () => {
    const source = readFileSync(resolve(import.meta.dir, "settings.tsx"), "utf8");
    expect(source).not.toContain("settings-activation-status");
    expect(source).not.toMatch(/saved_revision|active_revision/);
  });
});

describe("a setting's row", () => {
  const item: SettingItem = {
    path: "connectors.mcp.tools_list_max_pages",
    value: 150000000,
    meta: {
      source: "global",
      scope: "tenant",
      sensitive: false,
      requiresRestart: true,
      description: "Hard cap on tokens consumed per calendar month. 0 = unlimited.",
      kind: "number",
    },
  };
  const html = render(
    <SettingItemRow item={item} index={3} highlighted={false}>
      <input data-testid="setting-input-3" />
    </SettingItemRow>,
  );

  test("reads as a name, not a key", () => {
    expect(html).toContain("Externes MCP · Seiten der Werkzeugliste");
  });

  test("keeps its restart, source and scope notes behind its (?), not as a line of its own", () => {
    expect(visibleMarkup(html)).not.toContain(de("settings.restart"));
    expect(visibleMarkup(html)).not.toContain("Gilt für");
    expect(html).toContain("Gilt für: Arbeitsbereich");
    expect(html).toContain('data-testid="setting-help-3"');
    expect(html).toContain('data-requires-restart="true"');
    expect(settingRowNotes(item, de).map((note) => note.text)).toEqual([
      de("settings.restart"),
      "Gilt für: Arbeitsbereich",
    ]);
  });

  test("has no technical disclosure, and neither the key nor the engine's English as text", () => {
    expect(html).not.toContain("<details");
    expect(html).not.toContain("setting-technical-");
    expect(html).not.toContain("Hard cap on tokens");
    expect(html).not.toContain('data-slot="technical-details"');
    expect(html).toContain('data-setting-path="connectors.mcp.tools_list_max_pages"');
    expect(html.replace(/data-setting-path="[^"]*"/, "")).not.toContain(
      "connectors.mcp.tools_list_max_pages",
    );
  });

  test("offers the key to copy only to those who may change settings", () => {
    expect(html).not.toContain('data-testid="setting-copy-key-3"');
    const writer = render(
      <SettingItemRow item={item} index={3} highlighted={false} canCopyKey>
        <input data-testid="setting-input-3" />
      </SettingItemRow>,
    );
    expect(writer).toContain('data-testid="setting-copy-key-3"');
    expect(writer).toContain(`aria-label="${de("settings.copyKey")}"`);
  });

  test("says what it applies to only where a workspace can differ", () => {
    expect(html).toContain('data-applies-to="true"');
    const globalItem = { ...item, meta: { ...item.meta, scope: "global" } };
    const global = render(
      <SettingItemRow item={globalItem} index={3} highlighted={false}>
        <input data-testid="setting-input-3" />
      </SettingItemRow>,
    );
    expect(global).not.toContain("data-applies-to");
    expect(settingRowNotes(globalItem, de).map((note) => note.id)).toEqual(["restart"]);
  });

  test("names the source behind the (?) only when it is not the plain installation value", () => {
    expect(settingRowNotes(item, de).some((note) => note.id === "source")).toBe(false);
    const tenantItem = { ...item, meta: { ...item.meta, source: "tenant" } };
    expect(settingRowNotes(tenantItem, de).find((note) => note.id === "source")?.text).toBe(
      de("settings.sourceIs", { source: "Arbeitsbereich" }),
    );
    const tenant = render(
      <SettingItemRow item={tenantItem} index={3} highlighted>
        <input data-testid="setting-input-3" />
      </SettingItemRow>,
    );
    expect(tenant).toContain('data-highlighted="true"');
  });

  test("states a structured default as changed without printing it", () => {
    const providers = {
      ...item,
      path: "llm.pricing.overrides",
      value: [{ model: "x" }],
      meta: { ...item.meta, kind: "array", default: [] },
    };
    const changed = render(
      <SettingItemRow item={providers} index={4} highlighted={false}>
        <input data-testid="setting-input-4" />
      </SettingItemRow>,
    );
    expect(changed).toContain('data-testid="setting-changed-4"');
    expect(changed).not.toContain('data-testid="setting-default-4"');
  });
});

describe("what a row says it applies to", () => {
  test("only a tenant-scoped leaf or a workspace's own value", () => {
    expect(settingAppliesToShown({ scope: "global", source: "global" })).toBe(false);
    expect(settingAppliesToShown({ scope: "global", source: "default" })).toBe(false);
    expect(settingAppliesToShown({ scope: "global", source: "env" })).toBe(false);
    expect(settingAppliesToShown({ scope: "tenant", source: "default" })).toBe(true);
    expect(settingAppliesToShown({ scope: "global", source: "tenant" })).toBe(true);
  });
});

describe("how a change is stored", () => {
  test("is answered once, behind the summary line's (?), in the plan's words", () => {
    const html = render(
      <SettingsSummary total={6} changed={1} filter="all" onFilter={() => undefined} />,
    );
    expect(html).toContain("6 Einstellungen · 1 geändert");
    expect(html).toContain('data-testid="settings-summary-help"');
    expect(de("settings.storage.body")).toContain("bis dahin läuft die vorherige Version weiter");
    const source = readFileSync(resolve(import.meta.dir, "settings.tsx"), "utf8");
    expect(source.match(/<SettingsSummary\b/g)?.length).toBe(1);
  });
});

function leafItem(
  path: string,
  value: unknown,
  meta: Partial<SettingItem["meta"]> & { kind: string },
): SettingItem {
  return {
    path,
    value,
    meta: { source: "default", scope: "global", sensitive: false, requiresRestart: false, ...meta },
  };
}

describe("a setting's control", () => {
  test("an enum is a select of the engine's values, not a text field", () => {
    const html = render(
      <SettingEnumSelect
        item={leafItem("log.level", "info", {
          kind: "enum",
          default: "info",
          enum_values: ["debug", "info"],
        })}
        index={0}
        value="info"
        disabled={false}
        onDraft={() => {}}
      />,
    );
    expect(html).toMatch(/<button[^>]*role="combobox"[^>]*data-testid="setting-input-0"/);
    expect(html).toContain('data-kind="enum"');
    expect(html).not.toMatch(/<input[^>]*data-testid="setting-input-0"/);
  });

  test("a number is a numeric field with its unit", () => {
    const html = render(
      <SettingNumberInput
        item={leafItem("sandbox.wall_ms", 30000, { kind: "number", default: 30000 })}
        index={1}
        value="30000"
        disabled={false}
        onDraft={() => {}}
      />,
    );
    expect(html).toMatch(/<input[^>]*type="number"[^>]*data-testid="setting-input-1"/);
    expect(html).toContain('data-testid="setting-unit-1"');
    expect(html).toContain(">ms<");
  });
});

describe("Geändert · Standard · Zurücksetzen on the row", () => {
  const budget = leafItem("connectors.mcp.tools_list_max_pages", 500, {
    kind: "number",
    default: 0,
  });
  const row = (item: SettingItem, draft?: string) =>
    render(
      <SettingItemRow item={item} index={2} highlighted={false} draft={draft} onReset={() => {}}>
        <input data-testid="setting-input-2" />
      </SettingItemRow>,
    );

  test("stands when the value is not the default, with the default and the reset", () => {
    const html = row(budget);
    expect(html).toContain('data-testid="setting-changed-2"');
    expect(html).toContain(de("settings.changed"));
    expect(html).toContain("Standard: 0");
    expect(html).toContain('data-testid="setting-reset-2"');
    expect(html).toContain(de("settings.reset"));
  });

  test("is absent at the default, and once the reset drafted it", () => {
    expect(row({ ...budget, value: 0 })).not.toContain('data-testid="setting-changed-2"');
    expect(row(budget, "0")).not.toContain('data-testid="setting-changed-2"');
  });

  test("an invalid number draft is flagged on its row", () => {
    expect(row(budget, "")).toContain('data-testid="setting-invalid-2"');
  });
});

describe("a secret", () => {
  const secret = (value: unknown) =>
    leafItem("llm.api_key", value, { kind: "string", sensitive: true, default: "" });
  const control = (item: SettingItem, draft?: string) =>
    render(
      <SettingSecretControl
        item={item}
        index={4}
        draft={draft}
        disabled={false}
        onDraft={() => {}}
        onCancel={() => {}}
      />,
    );

  test("says it is stored and offers to replace it, without a field", () => {
    const html = control(secret("***"));
    expect(html).toContain(de("settings.secret.stored"));
    expect(html).toContain(de("settings.secret.replace"));
    expect(html).toContain('data-stored="true"');
    expect(html).not.toContain("<input");
    expect(html).not.toContain("***");
  });

  test("says it is not stored and offers to store one", () => {
    const html = control(secret(null));
    expect(html).toContain(de("settings.secret.notStored"));
    expect(html).toContain(de("settings.secret.store"));
    expect(html).not.toContain("data-stored");
  });

  test("the password field appears only after the click", () => {
    const html = control(secret("***"), "");
    expect(html).toMatch(/<input[^>]*type="password"/);
    expect(html).toContain('data-testid="setting-secret-cancel-4"');
  });

  test("the hint stands once per section, behind (?), not on each secret row", () => {
    const items = [secret("***"), { ...secret(null), path: "llm.providers.openai.api_key" }];
    const heading = render(
      <SettingsSection section="llm" items={items} testId="settings-section-llm">
        <span />
      </SettingsSection>,
    );
    expect(heading.split('data-testid="settings-secret-hint-llm"').length - 1).toBe(1);
    const rowHtml = render(
      <SettingItemRow item={secret("***")} index={4} highlighted={false}>
        <span />
      </SettingItemRow>,
    );
    expect(rowHtml).not.toContain(de("settings.secretExternalOnly"));
    expect(
      render(
        <SettingsSection section="log" items={[]} testId="settings-section-log">
          <span />
        </SettingsSection>,
      ),
    ).not.toContain("settings-secret-hint");
  });
});
