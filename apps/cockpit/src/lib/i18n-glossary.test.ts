import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ERROR_CATALOG, ERROR_CAUSE_LABELS } from "@shared/error-catalog.ts";
import { RETIRED_ENGLISH, RETIRED_GERMAN } from "@shared/i18n/retired-terms.ts";
import { de as uiGerman } from "@ui/i18n/de";
import { en as uiEnglish } from "@ui/i18n/en";
import { CATALOGS, interpolate } from "@/lib/i18n";

const ROOT = dirname(dirname(dirname(dirname(dirname(fileURLToPath(import.meta.url))))));

function flatten(value: unknown, path: string, out: Record<string, string>): void {
  if (typeof value === "string") out[path] = value;
  else if (typeof value === "function") {
    const text = (value as (...args: unknown[]) => unknown)("1", "2", "x");
    if (typeof text === "string") out[path] = text;
  } else if (value && typeof value === "object")
    for (const [key, child] of Object.entries(value))
      flatten(child, path ? `${path}.${key}` : key, out);
}

const DESKTOP_ENTRY =
  /"([\w.-]+)":\s*\{\s*de:\s*(["`])((?:\\.|(?!\2)[\s\S])*)\2,\s*en:\s*(["`])((?:\\.|(?!\4)[\s\S])*)\4/g;

function desktopCatalog(file: string, locale: "de" | "en"): Record<string, string> {
  const source = readFileSync(join(ROOT, file), "utf8");
  const out: Record<string, string> = {};
  for (const match of source.matchAll(DESKTOP_ENTRY)) {
    const text = locale === "de" ? match[3] : match[5];
    if (match[1] && text !== undefined) out[`${file}:${match[1]}`] = text;
  }
  return out;
}

const DESKTOP_FILES = ["apps/desktop/src/shared/i18n.ts"];
const flat = (dict: unknown) => {
  const out: Record<string, string> = {};
  flatten(dict, "ui", out);
  return out;
};
const UI_GERMAN = flat(uiGerman);
const DESKTOP_GERMAN = Object.assign({}, ...DESKTOP_FILES.map((f) => desktopCatalog(f, "de")));
const DESKTOP_ENGLISH = Object.assign({}, ...DESKTOP_FILES.map((f) => desktopCatalog(f, "en")));
const errorTexts = (lang: "de" | "en") => {
  const out: Record<string, string> = {};
  flatten(
    {
      cases: Object.fromEntries(Object.entries(ERROR_CATALOG).map(([k, v]) => [k, v.text[lang]])),
      causes: ERROR_CAUSE_LABELS[lang],
    },
    "errors",
    out,
  );
  return out;
};
const ERRORS_GERMAN = errorTexts("de");
const ALL_GERMAN: Record<string, string> = {
  ...CATALOGS.de,
  ...UI_GERMAN,
  ...ERRORS_GERMAN,
  ...DESKTOP_GERMAN,
};
const ALL_ENGLISH: Record<string, string> = {
  ...CATALOGS.en,
  ...flat(uiEnglish),
  ...errorTexts("en"),
  ...DESKTOP_ENGLISH,
};

const STANDING_APPROVAL_VERBS = new Set([
  "authority.review.approve",
  "overview.action.approve",
  "overview.action.approveDialog",
  "permission.action.approve",
  "workflowStrip.action.grant",
]);

const TERM_TOKEN = /[A-Za-zÄÖÜäöüß]*(?:[Ll]auf|[Ll]äuf|Connector)[A-Za-zÄÖÜäöüß]*/g;
const EVERYDAY_LAUF =
  /^(?:läuft|laufen|laufend\w*|laufe|gelaufen|abgelaufen\w*|durchläuft|\w*verlauf\w*|\w*ablauf\w*|\w*abläufe\w*|laufzeit\w*|\w*aufruf\w*|laufwerk\w*)$/i;

function englishTermOffenders(catalog: Record<string, string>): string[] {
  return Object.entries(catalog).flatMap(([key, value]) =>
    [...value.matchAll(TERM_TOKEN)]
      .map((match) => match[0])
      .filter((word) => /onnector/i.test(word) || !EVERYDAY_LAUF.test(word))
      .map((word) => `${key}: ${word}`),
  );
}

const offenders = (catalog: Record<string, string>, patterns: readonly RegExp[]) =>
  Object.entries(catalog)
    .filter(([, value]) => patterns.some((pattern) => pattern.test(value)))
    .map(([key, value]) => `${key}: ${value}`);

describe("approval glossary", () => {
  test("German copy uses one word per concept", () => {
    expect(offenders(ALL_GERMAN, RETIRED_GERMAN)).toEqual([]);
  });

  test("English copy uses one word per concept", () => {
    expect(offenders(ALL_ENGLISH, RETIRED_ENGLISH)).toEqual([]);
  });

  test("Freigeben as a verb is reserved for a standing approval", () => {
    const verbs = Object.entries(CATALOGS.de)
      .filter(([, value]) => /^Freigeben/.test(value))
      .map(([key]) => key);
    expect(verbs.filter((key) => !STANDING_APPROVAL_VERBS.has(key))).toEqual([]);
  });

  test("each decision names its own verb", () => {
    expect(CATALOGS.de["chat.approval.approve"]).toBe("Einmal erlauben");
    expect(CATALOGS.en["chat.approval.approve"]).toBe("Allow once");
    expect(CATALOGS.de["prepared.approve"]).toBe("Übernehmen");
    expect(CATALOGS.en["prepared.approve"]).toBe("Apply");
    expect(CATALOGS.de["decisions.applyFix"]).toBe("Korrektur übernehmen");
    expect(CATALOGS.de["connectedClients.ungranted"]).toBe("Ohne Zugriff");
    expect(CATALOGS.en["connectedClients.ungranted"]).toBe("No access");
    for (const key of ["connectedClients.live", "connectedClients.noneGranted"] as const) {
      expect(CATALOGS.de[key]).not.toContain("Freigabe");
      expect(CATALOGS.en[key]).not.toContain("approval");
    }
    expect(CATALOGS.de["chat.liveTest.title"]).toBe("Einzel-Run");
    expect(CATALOGS.de["tool.name.dryRunWorkflow"]).toBe("Probe-Run eines Workflows");
    expect(CATALOGS.de["skills.rejected"]).toBe("Vorschlag verworfen: {name}");
    expect(CATALOGS.de["skills.reject"]).toBe("Verwerfen");
    expect(CATALOGS.en["skills.reject"]).toBe("Discard");
  });

  test("audit names a standing approval Freigabe", () => {
    expect(CATALOGS.de["audit.action.authorityGranted"]).toBe("Freigabe erteilt");
    expect(CATALOGS.de["audit.action.authorityRevoked"]).toBe("Freigabe widerrufen");
    expect(CATALOGS.de["audit.action.authorityInherited"]).toBe("Freigabe übernommen");
    expect(CATALOGS.en["audit.action.authorityGranted"]).toBe("Approval granted");
    expect(CATALOGS.en["audit.action.authorityRevoked"]).toBe("Approval revoked");
    expect(CATALOGS.en["audit.action.authorityInherited"]).toBe("Approval carried over");
    expect(CATALOGS.de["audit.action.approvalGranted"]).not.toBe(
      CATALOGS.de["audit.action.authorityGranted"],
    );
  });

  test("retired approval keys are gone", () => {
    for (const key of [
      "authority.revoke",
      "authority.revokeTitle",
      "authority.revokeDescription",
      "authority.activateOnly",
      "authority.grantConfirmUntilRevoked",
      "authority.existing.title",
      "authority.content.title",
      "authority.report.title",
      "chat.activation.title",
      "chat.activation.singleTitle",
      "decisions.approve",
      "chat.activation.review",
    ]) {
      expect(Object.hasOwn(CATALOGS.en, key)).toBe(false);
      expect(Object.hasOwn(CATALOGS.de, key)).toBe(false);
    }
  });
});

const RETIRED_REDESIGN_GERMAN = [
  /Auf Anfrage/,
  /Abgeschaltet/,
  /Erneut anmelden/,
  /Neu verbinden/,
  /neu verbunden/,
  /Nur aktivieren/,
  /vor dem Ausführen/,
  /Freigeben…/,
  /Kurzname/,
  /Technische Details/,
  /Technische Angaben/,
  /Anfragequelle/,
  /Tool-Kette/,
  /nicht dokumentiert/,
  /Fundstück/,
  /Programmier-Assistent/,
  /Posteingang/,
  /Light logo|Mobile sheet|^Audience$/,
  /Auf Abruf/,
  /Nicht freigegeben/,
  /Freigabe nötig/,
  /Sitzungsrichtlinie/,
  /Prüfverfahren unbekannt/,
  /Weiterer Vorgang/,
];

describe("redesign glossary", () => {
  test("German copy keeps one term per concept", () => {
    expect(offenders(ALL_GERMAN, RETIRED_REDESIGN_GERMAN)).toEqual([]);
  });

  test("the shared UI and desktop catalogs are part of the check", () => {
    expect(ERRORS_GERMAN["errors.cases.reauth.body"]).toContain("Konnektor");
    expect(Object.keys(UI_GERMAN).length).toBeGreaterThan(50);
    expect(DESKTOP_GERMAN["apps/desktop/src/shared/i18n.ts:tray.open"]).toBe("SubKit öffnen");
    expect(DESKTOP_GERMAN["apps/desktop/src/shared/i18n.ts:tray.paused"]).toBe(
      "Pausiert bis zum Fortsetzen",
    );
    expect(DESKTOP_ENGLISH["apps/desktop/src/shared/i18n.ts:tray.open"]).toBe("Open SubKit");
    expect(Object.keys(DESKTOP_ENGLISH).length).toBe(Object.keys(DESKTOP_GERMAN).length);
  });

  test("German copy says Konnektor and keeps the product term Run in English", () => {
    expect(englishTermOffenders(ALL_GERMAN)).toEqual([]);
    expect(CATALOGS.de["cn.title"]).toBe(CATALOGS.de["nav.connectors"]);
    expect(CATALOGS.en["cn.title"]).toBe(CATALOGS.en["nav.connectors"]);
    expect(CATALOGS.de["nav.connectors"]).toBe("Konnektoren");
    expect(CATALOGS.en["nav.connectors"]).toBe("Connectors");
  });

  test("the term check lets everyday German through", () => {
    expect(
      englishTermOffenders({
        a: "Der Run läuft, im Laufe des Tages, laufend, abgelaufen, gelaufen, Laufwerk",
        b: "Verlauf, Ablauf, Abläufe, Laufzeit-Geheimnis, Beispielaufruf, Konnektor-Vorlage",
      }),
    ).toEqual([]);
    expect(
      englishTermOffenders({
        a: "Der Lauf",
        b: "Läufe",
        c: "Probelauf",
        d: "Connector",
        e: "Laufergebnis",
      }),
    ).toEqual(["a: Lauf", "b: Läufe", "c: Probelauf", "d: Connector", "e: Laufergebnis"]);
  });

  test("roles show their display names, never their keys", () => {
    expect(
      [
        "role.admin",
        "role.member",
        "role.enduser",
        "role.portalTokenUser",
        "role.metricsScraper",
      ].map((key) => CATALOGS.de[key as keyof typeof CATALOGS.de]),
    ).toEqual(["Administrator", "Mitglied", "Anwender", "Portal-Zugang", "Messwerte-Abruf"]);
    expect(CATALOGS.en["role.enduser"]).toBe("User");
  });

  test("each step kind has its own name; a service query and a workflow start no longer collide", () => {
    expect(CATALOGS.de["workflow.kind.request"]).toBe("Dienst abfragen");
    expect(CATALOGS.de["workflow.kind.call"]).toBe("Workflow starten");
    expect(CATALOGS.de["workflow.kind.parallel"]).toBe("Gleichzeitig");
    expect(CATALOGS.en["workflow.kind.request"]).not.toBe(CATALOGS.en["workflow.kind.call"]);
  });

  test("a run starts by hand and a switched-off object is switched off", () => {
    expect(CATALOGS.de["workflows.trigger.request"]).toBe("Manuell");
    expect(CATALOGS.de["workflowStrip.state.unapproved"]).toBe("Braucht Freigabe");
    expect(CATALOGS.en["workflowStrip.state.unapproved"]).toBe("Needs approval");
    expect(CATALOGS.de["connectorState.off"]).toBe("Ausgeschaltet");
    expect(CATALOGS.de["workflowStrip.state.paused"]).toBe("Pausiert");
    expect(CATALOGS.de["common.technical"]).toBe("Details");
    expect(CATALOGS.en["common.technical"]).toBe("Details");
    expect(CATALOGS.de["run.environment.dev"]).toBe("Test");
  });

  test("triggers carry the glossary names in both languages", () => {
    expect(
      ["workflows.trigger.schedule", "workflows.trigger.webhook", "workflows.trigger.request"].map(
        (key) => [
          CATALOGS.de[key as keyof typeof CATALOGS.de],
          CATALOGS.en[key as keyof typeof CATALOGS.en],
        ],
      ),
    ).toEqual([
      ["Zeitplan", "Schedule"],
      ["Webhook", "Webhook"],
      ["Manuell", "Manual"],
    ]);
  });

  test("German branding settings carry no untranslated English labels", () => {
    const names = new Set(["Standard", "Indigo", "Teal"]);
    const untranslated = Object.entries(CATALOGS.de)
      .filter(([key]) => key.startsWith("branding."))
      .filter(([key, value]) => CATALOGS.en[key as keyof typeof CATALOGS.en] === value)
      .filter(([, value]) => !names.has(value))
      .map(([key, value]) => `${key}: ${value}`);
    expect(untranslated).toEqual([]);
    expect(CATALOGS.de["branding.darkLogo"]).toBe("Logo für dunkles Design");
  });

  test("a number never breaks away from its percent sign", () => {
    const loose = (["de", "en"] as const).flatMap((locale) =>
      Object.entries(CATALOGS[locale])
        .filter(([, value]) => /\} %/.test(value))
        .map(([key]) => `${locale}:${key}`),
    );
    expect(loose).toEqual([]);
  });
});

const RETIRED_CALQUES_GERMAN = [/Textbaustein/];
const RETIRED_CALQUES_ENGLISH = [/text pieces?\b/i];

const HIDDEN_TERMS_GERMAN =
  /\b(?:Engine|Tokens?|JSON|Schema|HTTP|MCP|OAuth|Origin|Port|Payload|Slug|ID|Header)\b/;
const HIDDEN_TERMS_ENGLISH =
  /\b(?:engine|tokens?|JSON|schema|HTTP|MCP|OAuth|origin|port|payload|slug|ID|header)\b/i;

const LAYER_ONE_KEYS = [
  "settings.profile.name",
  "settings.profile.email",
  "settings.profile.role",
  "settings.profile.roleHelp",
  "settings.profile.passkey",
  "settings.profile.passkeyHelp",
  "settings.profile.language",
  "settings.profile.theme",
  "settings.profile.app",
  "settings.profile.steps",
  "settings.workspace.name",
  "settings.workspace.timezone",
  "settings.workspace.timezoneHelp",
  "settings.workspace.language",
  "settings.workspace.look",
  "settings.scope.question",
  "settings.question.access.signIn",
  "settings.question.access.products",
  "settings.question.access.assistants",
  "settings.question.access.egress",
  "settings.question.connections.connectors",
  "settings.question.connections.chat",
  "settings.question.connections.chatLine",
  "settings.question.connections.storage",
  "settings.question.notifications.push",
  "settings.question.notifications.threshold",
  "settings.question.notifications.quiet",
  "settings.question.notifications.quietHelp",
  "settings.question.notifications.retention",
  "settings.question.notifications.rules",
  "settings.question.operations.deployment",
  "settings.question.operations.deploymentLine",
  "settings.notifications.on",
  "settings.notifications.quiet",
  "settings.ai.provider.question",
  "settings.ai.model.question",
  "settings.ai.model.priceDetail",
  "settings.ai.fallback.question",
  "settings.ai.summarize.question",
  "settings.ai.suggestion.question",
  "settings.ai.key.question",
  "aiSetup.providers.title",
  "aiSetup.providers.empty",
  "aiSetup.providers.removeConfirm",
  "aiSetup.providers.removeConsequence",
  "aiSetup.model.title",
  "aiSetup.model.waiting",
  "aiSetup.fallback.title",
  "aiSetup.budget.title",
  "aiSetup.budget.help",
  "aiSetup.row.question",
  "workspace.approvals.help",
  "workspace.approvalClasses.title",
  "workspace.approvalClasses.intro",
  "workspace.approvalClasses.profileHint.careful",
  "workspace.approvalClasses.profileHint.standard",
  "workspace.approvalClasses.profileHint.quick",
  "workspace.approvalClasses.kind.subkit_changes",
  "workspace.approvalClasses.kind.sign_in",
  "workspace.approvalClasses.kind.connector_changes",
  "workspace.approvalClasses.kind.settings_rights",
  "workspace.approvalClasses.kind.runs",
  "authority.review.lead",
  "authority.review.runtimeValues",
  "authority.review.model.only",
  "authority.review.model.also",
  "vault.empty.body",
  "vault.payments.intro",
  "notes.intro",
  "notes.empty.body",
  "notes.save.label",
  "notes.save.help",
  "kn.inbox.onboardTitle",
  "kn.inbox.onboardText",
  "common.storedEncrypted",
] as const;

describe("calm UI terms (R8)", () => {
  test("no German calque stands in for a term of art", () => {
    expect(offenders(ALL_GERMAN, RETIRED_CALQUES_GERMAN)).toEqual([]);
    expect(offenders(ALL_ENGLISH, RETIRED_CALQUES_ENGLISH)).toEqual([]);
  });

  test("labels, intros and visible hints keep technical terms out", () => {
    const hits = LAYER_ONE_KEYS.flatMap((key) => {
      expect(Object.hasOwn(CATALOGS.de, key), key).toBe(true);
      return [
        ...(HIDDEN_TERMS_GERMAN.test(CATALOGS.de[key]) ? [`de:${key}`] : []),
        ...(HIDDEN_TERMS_ENGLISH.test(CATALOGS.en[key]) ? [`en:${key}`] : []),
      ];
    });
    expect(hits).toEqual([]);
  });

  test("the term check catches a hidden term and lets product nouns through", () => {
    expect(HIDDEN_TERMS_GERMAN.test("Preise je 1 Mio. Tokens")).toBe(true);
    expect(HIDDEN_TERMS_ENGLISH.test("Sent over HTTP")).toBe(true);
    expect(HIDDEN_TERMS_GERMAN.test("Connector, Run, Workflow, Skill, Webhook")).toBe(false);
    expect(HIDDEN_TERMS_ENGLISH.test("Your report is idle and supported")).toBe(false);
  });

  test("tokens are explained once, behind help, as tokens", () => {
    expect(CATALOGS.de["aiSetup.tokens.explain"]).toContain("Tokens");
    expect(Object.hasOwn(CATALOGS.de, "settings.ai.tokens.explain")).toBe(false);
    expect(Object.hasOwn(CATALOGS.de, "settings.ai.tokens.what")).toBe(false);
  });
});

describe("one word per stop", () => {
  const PERSON_PAUSED = [
    "automation.state.paused",
    "schedule.isPaused",
    "invocation.schedule.state.paused",
    "workflowStrip.state.paused",
    "notifications.paused",
    "tasks.filter.paused",
    "audit.reason.taskPaused",
  ] as const;
  const AUTO_PAUSED = [
    "overview.state.autoPaused",
    "overview.reason.schedule_auto_paused",
    "overview.reason.task_owner_unavailable",
    "notifications.event.schedule.auto_paused",
    "scheduleAutoPause.title",
    "tasks.strip.pausedOwner",
    "scheduleHistory.reason.repeated_failures",
  ] as const;
  const HELD = [
    "schedules.held.title",
    "schedules.held.since",
    "schedules.held.group",
    "scheduleHistory.state.held",
    "chat.schedule.pending",
    "pwa.notify.title.stopped",
    "operations.cause.held_for_review",
    "overview.reason.execution_authority_expired",
  ] as const;

  test("what a person paused is paused", () => {
    for (const key of PERSON_PAUSED) {
      expect(CATALOGS.de[key], key).toBe("Pausiert");
      expect(CATALOGS.en[key], key).toBe("Paused");
    }
  });

  test("what SubKit paused by itself says automatically", () => {
    for (const key of AUTO_PAUSED) {
      expect(CATALOGS.de[key].toLowerCase(), key).toContain("automatisch pausiert");
      expect(CATALOGS.en[key].toLowerCase(), key).toMatch(/paused automatically/);
    }
  });

  test("what waits for an approval is on hold, never paused, blocked or stopped", () => {
    for (const key of HELD) {
      expect(CATALOGS.de[key].toLowerCase(), key).toMatch(/angehalten/);
      expect(CATALOGS.en[key].toLowerCase(), key).toContain("on hold");
      expect(CATALOGS.de[key], key).not.toMatch(/pausiert|blockiert/i);
      expect(CATALOGS.en[key], key).not.toMatch(/paused|blocked|stopped/i);
    }
  });

  test("no state is called by another state's word", () => {
    const pausedAsHeld = Object.entries(CATALOGS.de).filter(
      ([key, value]) => /paused/i.test(key) && /angehalten/i.test(value),
    );
    expect(pausedAsHeld).toEqual([]);
    const heldAsPaused = Object.entries(CATALOGS.de).filter(
      ([key, value]) => /\.held\b|held_/i.test(key) && /pausiert|blockiert/i.test(value),
    );
    expect(heldAsPaused).toEqual([]);
  });
});

import baseline from "./calm-copy.allowed.json";
import ceiling from "./calm-copy.baseline.json";
import { baselineErrors, copy, violations } from "./calm-copy.test-support";

test("AC-7/8: terms of art stay technical and exceptions only shrink", () => {
  expect(baselineErrors(violations(copy, "R8"), baseline.R8, ceiling.R8)).toEqual([]);
});
for (const catalog of ["cockpit", "desktop"])
  for (const locale of ["de", "en"]) {
    for (const term of [
      "Engine",
      "Token",
      "Origin",
      "Port",
      "Bundle",
      "Schema",
      "JSON",
      "HTTP",
      "MCP",
    ]) {
      test(`AC-7: rejects ${catalog}/${locale} everyday ${term}`, () => {
        for (const key of ["example.title", "example.details"]) {
          expect(violations([{ catalog, locale, key, text: term }], "R8")).toHaveLength(1);
        }
        expect(
          violations(
            [{ catalog: "cockpit", locale, key: "invocation.http.method", text: term }],
            "R8",
          ),
        ).toEqual([]);
      });
    }
  }

test("R8 scans rendered words beside substitutions, not substitution names", () => {
  for (const locale of ["de", "en"] as const) {
    const key = "workspace.approvals.httpTargetInvalid";
    const text = CATALOGS[locale][key];
    expect(text).toContain("{origin}");
    const displayed = interpolate(text, { origin: "https://example.test" });
    expect(displayed).toContain("https://example.test");
    expect(displayed).not.toContain("{origin}");
    expect(violations([{ catalog: "cockpit", locale, key, text }], "R8")).toEqual([]);
    for (const term of [
      "Engine",
      "Token",
      "Origin",
      "Port",
      "Bundle",
      "Schema",
      "JSON",
      "HTTP",
      "MCP",
    ]) {
      for (const surrounding of [
        term + "{origin}",
        "{origin}" + term,
        term + " {origin} " + term,
      ]) {
        expect(
          violations([{ catalog: "cockpit", locale, key, text: surrounding }], "R8"),
        ).toHaveLength(1);
      }
    }
  }
});

for (const locale of ["de", "en"] as const)
  for (const [catalog, key] of [
    ["desktop", "workspace.err.disk.body"],
    ["cockpit", "audit.run.engine"],
  ] as const)
    test(`R8 rejects unmatched braced words at ${catalog}/${locale}/${key}`, async () => {
      const { fill } = await import("../../../desktop/src/shared/i18n");
      const entry = copy.find(
        (item) => item.catalog === catalog && item.locale === locale && item.key === key,
      )!;
      const text = entry.text + " {MCP}";
      const displayed =
        catalog === "desktop" ? fill(text) : interpolate(text, { workflow: "Example" });
      expect(displayed).toContain("{MCP}");
      expect(violations([{ ...entry, text }], "R8")).toHaveLength(1);
    });
