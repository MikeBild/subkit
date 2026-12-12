import { expect, test } from "bun:test";
import { auditTechnicalKeys } from "./calm-audit-layers.test-support";
import baseline from "./calm-copy.allowed.json";
import ceiling from "./calm-copy.baseline.json";
import { baselineErrors, copy, violations } from "./calm-copy.test-support";

test("AC-6/8: raw placeholders stay technical and exceptions only shrink", () => {
  expect(baselineErrors(violations(copy, "R7"), baseline.R7, ceiling.R7)).toEqual([]);
});
for (const catalog of ["cockpit", "desktop"])
  for (const locale of ["de", "en"]) {
    for (const term of ["{reason}", "{code}", "{error}"]) {
      test(`AC-6: rejects ${catalog}/${locale} sentence containing ${term}`, () => {
        const entry = { catalog, locale, key: "example.sentence", text: `Failed: ${term}` };
        expect(violations([entry], "R7")).toHaveLength(1);
        expect(
          violations([{ ...entry, catalog: "cockpit", key: "invocation.http.method" }], "R7"),
        ).toEqual([]);
      });
    }
  }
test("AC-8: additions, stale exceptions and cross-locale/key exemptions are rejected", () => {
  expect(baselineErrors(["old", "new"], ["old", "new"], ["old"])).toEqual(["growth: new"]);
  expect(baselineErrors([], ["old"], ["old"])).toEqual(["stale: old"]);
  expect(baselineErrors([], [], ["old"])).toEqual([]);
  const original = { catalog: "cockpit", locale: "de", key: "x", text: "{error}" };
  const ids = violations([original], "R7");
  for (const change of [{ catalog: "desktop" }, { locale: "en" }, { key: "y" }]) {
    expect(
      baselineErrors(violations([{ ...original, ...change }], "R7"), ids, ids).some((e) =>
        e.startsWith("new:"),
      ),
    ).toBe(true);
  }
});

test("AC-8: the original exception ceiling cannot be silently extended", () => {
  const hash = new Bun.CryptoHasher("sha256").update(JSON.stringify(ceiling)).digest("hex");
  expect(hash).toBe("5214e689c8424d046ba799342a70cc2eb9173e77673da59cb8141bd652a7ecdd");
});
test("AC-6: engine-sentence, model-failure and desktop producers reach the check", () => {
  expect(copy.some((entry) => entry.catalog === "desktop" && entry.key === "tray.open")).toBe(true);
  expect(copy.some((entry) => entry.key === "engine.code.sensitive_execution_failure")).toBe(true);
  expect(copy.some((entry) => entry.key.startsWith("modelFailure."))).toBe(true);
});

for (const rule of ["R7", "R8"] as const) {
  test(`AC-6/7: ${rule} uses verified display layers, not key spelling`, () => {
    for (const locale of ["de", "en"]) {
      const text =
        rule === "R7"
          ? "{reason} {code} {error}"
          : "Engine Token Origin Port Bundle Schema JSON HTTP MCP";
      for (const key of [
        "chat.playbook.requiredAssurance.technical",
        "chat.playbook.assurance.technical",
        "common.technical",
        "example.technical.raw",
      ]) {
        expect(
          violations([{ catalog: "cockpit", locale, key, text }], rule).length,
        ).toBeGreaterThan(0);
      }
      for (const key of [
        "invocation.http.method",
        "stepEditor.sandboxToolsHelp",
        "stepEditor.queryHelp",
        "stepEditor.bodyHelp",
        "connectorDetail.tools.inputSchema",
        "errorRows.status",
        "error.http",
        "workflow.fact.maxOutputTokens",
      ]) {
        expect(violations([{ catalog: "cockpit", locale, key, text }], rule)).toEqual([]);
        expect(
          violations([{ catalog: "desktop", locale, key, text }], rule).length,
        ).toBeGreaterThan(0);
      }
    }
  });
}

for (const rule of ["R7", "R8"] as const) {
  test(`AC-8: ${rule} rejects duplicate active exceptions`, () => {
    const allowed = baseline[rule];
    expect(
      baselineErrors(violations(copy, rule), [...allowed, allowed[0]!], ceiling[rule]),
    ).toContain(`duplicate: ${allowed[0]}`);
  });
  test(`AC-6/7: ${rule} accepts verified Desktop technical facts only`, () => {
    for (const locale of ["de", "en"]) {
      const text =
        rule === "R7"
          ? "{reason} {code} {error}"
          : "Engine Token Origin Port Bundle Schema JSON HTTP MCP";
      for (const key of ["err.code", "err.url", "err.app", "err.needs"])
        expect(violations([{ catalog: "desktop", locale, key, text }], rule)).toEqual([]);
      expect(
        violations([{ catalog: "desktop", locale, key: "err.tech", text }], rule).length,
      ).toBeGreaterThan(0);
    }
  });
}
test("AC-6/7: standalone AI copy producers reach both rules in both locales", () => {
  for (const locale of ["de", "en"])
    for (const key of [
      "aiRoleCopy.loadError",
      "AI_PROVIDER_SETUP_COPY.choose",
      "aiRoleCopy.capabilityMissing",
    ]) {
      const entry = copy.find(
        (item) => item.catalog === "cockpit" && item.locale === locale && item.key === key,
      );
      expect(entry).toBeDefined();
      if (!entry) continue;
      for (const rule of ["R7", "R8"] as const) {
        const text = rule === "R7" ? "{error}" : "MCP";
        expect(violations([{ ...entry, text }], rule)).toHaveLength(1);
      }
    }
});

for (const rule of ["R7", "R8"] as const)
  test(`AC-6/7: ${rule} accepts audit technical rendering and rejects ordinary audit copy`, () => {
    for (const locale of ["de", "en"]) {
      const text = rule === "R7" ? "{reason}" : "HTTP";
      expect(
        violations([{ catalog: "cockpit", locale, key: "audit.timeline.utc", text }], rule),
      ).toEqual([]);
      for (const key of ["audit.detail.what", "audit.timeline.trace", "audit.timeline.actorId"])
        expect(violations([{ catalog: "cockpit", locale, key, text }], rule)).toHaveLength(1);
    }
  });

test("AC-6/7: audit layer classification follows rows and filtered facts, excluding shared keys", () => {
  const direct = `const tech = [[t("audit.fixture.utc"), "now"]]; const view = <TechDetail rows={tech} />;`;
  const filtered = `const facts = [{ tech: true, label: t("audit.fixture.utc"), value: "now" }, { label: t("audit.fixture.local"), value: "now" }]; const view = <TechDetail rows={facts.filter(fact => fact.tech).map(fact => [fact.label, fact.value])} />;`;
  expect([...auditTechnicalKeys([direct, filtered])]).toEqual(["audit.fixture.utc"]);
  expect([
    ...auditTechnicalKeys([direct, filtered, 'const label = t("audit.fixture.utc");']),
  ]).toEqual([]);
  expect([...auditTechnicalKeys([direct.replace("TechDetail", "FactList")])]).toEqual([]);
  expect([...auditTechnicalKeys([filtered.replace("tech: true", "tech: false")])]).toEqual([]);
});
