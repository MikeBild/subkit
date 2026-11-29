import { CLIPPER_SCOPE } from "@shared/clipper-auth.ts";

export const consentScopeLabels: Record<"de" | "en", Record<string, [string, string]>> = {
  de: {
    "mcp:read": ["Lesen", "Veröffentlichte Inhalte, Ressourcen und Kennzahlen lesen"],
    "mcp:authoring": ["Bearbeiten", "Entwürfe, Versionen und Vorschauen anlegen"],
    "mcp:admin": ["Verwalten", "Freigaben erteilen und Zugriff verwalten"],
    "metrics:read": ["Betriebszähler", "Betriebszähler lesen — sonst nichts"],
    [CLIPPER_SCOPE]: ["Web Clipper", "Kategorien lesen und ausgewählte Inhalte im Eingang sammeln"],
    "subkit:login": ["CLI-Anmeldung", "Einen persönlichen Schlüssel für die SubKit CLI ausstellen"],
  },
  en: {
    "mcp:read": ["Read", "Read published content, resources and product statistics"],
    "mcp:authoring": ["Authoring", "Create drafts, revisions and previews"],
    "mcp:admin": ["Administration", "Publish releases and administer access"],
    "metrics:read": ["Operational counters", "Read the operational counters — nothing else"],
    [CLIPPER_SCOPE]: ["Web Clipper", "Read categories and collect selected content in the inbox"],
    "subkit:login": ["CLI sign-in", "Issue a personal key for the SubKit CLI"],
  },
};
