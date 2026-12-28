import { describe, expect, test } from "bun:test";
import { connectorAuthState, needsRenewal } from "@/features/connectors/model/connector-auth-state";
import {
  attentionRow,
  attentionSentence,
  sentenceText,
} from "@/features/overview/model/overview-model";
import { CATALOGS, translate } from "@/lib/i18n";
import { signInLine } from "./connector-detail-model";
import {
  CONNECTOR_STRIP_KEYS,
  type ConnectorStripInput,
  connectorRecordStrip,
  connectorStrip,
  connectorStripActionKey,
} from "./connector-strip";
import { connectorHealth, sortCards } from "./connectors-model";

const rejected = {
  auth_type: "oauth2",
  needs_reauth: true,
  auth_failed_reason: "oauth2_client_rejected:deleted_client",
};

function input(overrides: Partial<ConnectorStripInput>): ConnectorStripInput {
  return {
    auth: "connected",
    way: "provider",
    enabled: true,
    health: "ok",
    probe: null,
    missingScopes: 0,
    returned: false,
    signInFailed: false,
    rights: { write: true, test: true },
    ...overrides,
  };
}

const inboxItem = {
  id: "connector:c",
  class: "failing",
  severity: "urgent",
  kind: "connector",
  subject: { kind: "connector", id: "c", name: "Search Console" },
  reason: "oauth_client_rejected",
  trigger: null,
  cause_class: null,
  counts: {},
  since: "2026-12-28T08:00:00.000Z",
  deadline: null,
  detail: null,
  actions: [],
} as unknown as Parameters<typeof attentionRow>[0];

describe("bug #1746: a connector whose OAuth client the provider rejected", () => {
  test("reads as a rejected client, not as an expired sign-in", () => {
    for (const code of ["deleted_client", "invalid_client", "unauthorized_client"])
      expect(
        connectorAuthState({ ...rejected, auth_failed_reason: `oauth2_client_rejected:${code}` }),
      ).toBe("client_rejected");
    expect(
      connectorAuthState(rejected, { ok: false, error_code: "credential_expired" }, null),
    ).toBe("client_rejected");
    expect(needsRenewal("client_rejected")).toBe(true);
  });

  test("a rejected refresh token or a replaced client keeps today's expired sign-in", () => {
    expect(
      connectorAuthState({
        ...rejected,
        auth_failed_reason: "oauth2 refresh token rejected by the IdP",
      }),
    ).toBe("expired");
    expect(
      connectorAuthState({
        ...rejected,
        auth_failed_reason: "oauth client replaced — sign in again",
      }),
    ).toBe("expired");
    expect(connectorAuthState({ ...rejected, needs_reauth: false, health_state: "ok" })).not.toBe(
      "client_rejected",
    );
  });

  test("the status strip leads to entering client credentials, not to signing in again", () => {
    const strip = connectorStrip(input({ auth: "client_rejected", probe: { ok: false } }));
    expect(strip).toMatchObject({
      kind: "clientRejected",
      tone: "error",
      action: { kind: "client" },
    });
    expect(strip.lower).not.toContain("unreachable");
    expect(connectorStripActionKey({ kind: "client" })).toBe("connectorStrip.action.enterClient");
    expect(
      connectorStrip(input({ auth: "client_rejected", rights: { write: false, test: true } }))
        .action,
    ).toBeNull();
    expect(connectorRecordStrip(rejected).kind).toBe("clientRejected");
    expect(connectorStrip(input({ auth: "expired" }))).toMatchObject({
      kind: "expired",
      action: { kind: "renew", way: "provider" },
    });
  });

  test("the copy says what to do in German and English, without technical codes", () => {
    for (const locale of ["en", "de"] as const) {
      const catalog = CATALOGS[locale] as Record<string, string>;
      for (const key of [
        CONNECTOR_STRIP_KEYS.clientRejected,
        "connectorStrip.line.clientRejected",
        "connectorStrip.action.enterClient",
        "connectorCredentials.clientRejected",
        "cn.health.clientRejected",
        "overview.reason.oauth_client_rejected",
        "overview.short.oauth_client_rejected",
      ]) {
        const text = catalog[key];
        expect(text, `${locale}:${key}`).toBeTruthy();
        expect(text).not.toMatch(/deleted_client|invalid_client|unauthorized_client|oauth2?_/);
      }
    }
    expect(translate("en", "connectorStrip.line.clientRejected")).toContain("does not help");
    expect(translate("de", "connectorStrip.line.clientRejected")).not.toBe(
      translate("en", "connectorStrip.line.clientRejected"),
    );
    expect(signInLine("client_rejected", "provider")).toBe("connectorCredentials.clientRejected");
    expect(signInLine("expired", "provider")).toBe("connectorCredentials.renewAtProvider");
  });

  test("the connector list and the inbox use the same cause", () => {
    expect(connectorHealth({ health_state: "ok", ...rejected })).toBe("clientRejected");
    expect(
      connectorHealth({
        health_state: "ok",
        needs_reauth: true,
        auth_failed_reason: "oauth2 refresh token rejected by the IdP",
      }),
    ).toBe("reauth");
    const cards = sortCards([
      { name: "b", health: "healthy" },
      { name: "a", health: "clientRejected" },
    ] as unknown as Parameters<typeof sortCards>[0]);
    expect(cards[0]?.health).toBe("clientRejected");
    const row = attentionRow(
      {
        ...inboxItem,
      },
      (key, values) => translate("en", key, values),
    );
    expect(row.badge.label).toBe(CONNECTOR_STRIP_KEYS[connectorRecordStrip(rejected).kind]);
  });

  test("the inbox row reads as one plain sentence in English and German", () => {
    const now = Date.parse("2026-12-28T08:04:00.000Z");
    const rendered = (locale: "en" | "de") =>
      sentenceText(
        attentionSentence(inboxItem, (key, values) => translate(locale, key, values), now),
      );
    expect(rendered("en")).toBe(
      "The connector “Search Console” can’t sign in because the provider no longer accepts the app — for 4 minutes.",
    );
    expect(rendered("de")).toBe(
      "Der Konnektor „Search Console“ kann sich nicht anmelden, weil der Anbieter die App nicht mehr akzeptiert — seit 4 Minuten.",
    );
    for (const locale of ["en", "de"] as const) {
      const subject = translate(locale, "overview.subject.connector", {
        name: translate(locale, "overview.quoted", { name: "Search Console" }),
      });
      const text = rendered(locale);
      expect(text.startsWith(subject), `${locale}: ${text}`).toBe(true);
      expect(text.indexOf(subject, 1), `${locale}: ${text}`).toBe(-1);
      expect(text).not.toMatch(/deleted_client|invalid_client|unauthorized_client|oauth2?_/);
    }
  });
});
