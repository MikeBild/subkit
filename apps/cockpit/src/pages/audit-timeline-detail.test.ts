import { describe, expect, test } from "bun:test";
import type { TimelineEntry } from "@/features/audit/model/audit-timeline-model";
import {
  auditChangeValue,
  changedFieldsDescription,
  unverifiedApiKeyClient,
} from "@/features/audit/ui/audit-timeline";
import { translate } from "@/lib/i18n";

describe("Audit details", () => {
  test("states the API client cannot be verified from an ordinary key or a reported user agent", () => {
    expect(
      unverifiedApiKeyClient({
        access_type: "api_key",
        api_key_id: "key-a",
        credential_origin: null,
        origin_source: "api",
        user_agent: "subkit-cli/1.0",
      } as TimelineEntry),
    ).toBe(true);
    expect(
      unverifiedApiKeyClient({
        access_type: "api_key",
        api_key_id: "key-a",
        credential_origin: "cli_oauth_session",
        origin_source: "api",
        user_agent: "HTTP client",
      } as TimelineEntry),
    ).toBe(false);
    expect(
      unverifiedApiKeyClient({
        access_type: "api_key",
        api_key_id: "key-a",
        credential_origin: null,
        origin_source: "mcp",
        user_agent: "subkit-cli/1.0",
      } as TimelineEntry),
    ).toBe(false);
    expect(translate("de", "audit.timeline.clientApplication.unverifiedApiKey")).toContain(
      "Nicht verifiziert",
    );
    expect(translate("en", "audit.timeline.clientApplication.unverifiedApiKey")).toContain(
      "Unverified",
    );
  });

  test("renders translated field names without technical identifiers", () => {
    const fields = ["name", "status", "filename", "internal_field"];
    expect(changedFieldsDescription(fields, (key) => translate("de", key))).toBe(
      "Name, Zustand, Dateiname, Weiteres Feld",
    );
    expect(changedFieldsDescription(fields, (key) => translate("en", key))).toBe(
      "Name, State, File name, Other field",
    );
  });

  test("explains knowledge status values in both languages and keeps the recorded value", () => {
    const de = (key: Parameters<typeof translate>[1]) => translate("de", key);
    const en = (key: Parameters<typeof translate>[1]) => translate("en", key);
    expect(auditChangeValue("status", "inactive", "knowledge_source", de)).toBe(
      "Ausgeschaltet (inactive)",
    );
    expect(auditChangeValue("status", "processing", "knowledge_source", en)).toBe(
      "Being ingested (processing)",
    );
    expect(auditChangeValue("status", "unlisted", "knowledge_source", de)).toBe("unlisted");
    expect(auditChangeValue("status", "inactive", "workflow", de)).toBe("inactive");
  });
});
