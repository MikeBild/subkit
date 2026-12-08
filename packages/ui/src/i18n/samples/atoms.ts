import type { UiLang } from "../../lib/ui-context";

const de = {
  save: "Speichern",
  saveOnly: "Nur speichern",
  delete: "Löschen",
  newItem: "Neu",
  badge: { live: "Aktiv", draft: "Entwurf", failed: "Fehlgeschlagen", paused: "Pausiert" },
  pill: {
    success: "Läuft",
    warning: "Wartet auf Freigabe",
    danger: "Fehlgeschlagen",
    info: "Geplant",
    neutral: "Entwurf",
    long: "Wartet auf Freigabe durch das Finanzteam vor dem nächsten Lauf",
  },
  mono: "wf_rechnungen-abgleichen",
  panelTitle: "Rechnungen abgleichen",
  panelBody: "Holt neue Rechnungen aus Gmail und gleicht sie mit Lexoffice ab.",
  checkbox: { notify: "Bei Fehlern benachrichtigen", archive: "Alte Läufe archivieren" },
  collapsible: {
    trigger: "Technische Angaben",
    content: "Lauf 4821 · HTTP 502 · Lexoffice antwortete nicht rechtzeitig.",
  },
  input: {
    label: "Name des Workflows",
    placeholder: "z. B. Rechnungen abgleichen",
    value: "Rechnungen abgleichen",
    invalid: "Shopify-Bestellungen nach Google Sheets",
  },
  textarea: {
    label: "Was soll SubKit erledigen?",
    placeholder: "Beschreibe die Aufgabe in einem Satz",
    value:
      "Jeden Montag um 8 Uhr neue Shopify-Bestellungen der letzten Woche in Google Sheets übertragen und mir eine Zusammenfassung schicken.",
  },
  radio: {
    label: "Auslöser",
    manual: "Manuell",
    schedule: "Zeitplan",
    webhook: "Webhook",
    scheduleNote: "Jeden Montag um 8:00",
    webhookNote: "Bei neuer Bestellung",
  },
  switch: { label: "Workflow aktiv" },
  toggle: { bold: "Fett", pin: "Anheften" },
  stepDots: (current: number, total: number) => `Schritt ${current} von ${total}`,
  scroll: {
    label: "Letzte Läufe",
    run: (n: number) => `Lauf ${4800 + n} · Rechnungen abgleichen · erfolgreich`,
  },
  separator: { left: "Workflows", right: "Konnektoren" },
  avatar: { initials: "MB", alt: "Mike Bild" },
  progress: { label: "Import läuft" },
  connectors: ["Gmail", "Lexoffice", "Google Sheets", "Shopify", "Slack"],
};

export const atomsSamples: Record<UiLang, typeof de> = {
  de,
  en: {
    save: "Save",
    saveOnly: "Save only",
    delete: "Delete",
    newItem: "New",
    badge: { live: "Active", draft: "Draft", failed: "Failed", paused: "Paused" },
    pill: {
      success: "Running",
      warning: "Awaiting approval",
      danger: "Failed",
      info: "Scheduled",
      neutral: "Draft",
      long: "Awaiting approval from the finance team before the next run",
    },
    mono: "wf_reconcile-invoices",
    panelTitle: "Reconcile invoices",
    panelBody: "Fetches new invoices from Gmail and reconciles them with Lexoffice.",
    checkbox: { notify: "Notify on failures", archive: "Archive old runs" },
    collapsible: {
      trigger: "Technical details",
      content: "Run 4821 · HTTP 502 · Lexoffice did not respond in time.",
    },
    input: {
      label: "Workflow name",
      placeholder: "e.g. Reconcile invoices",
      value: "Reconcile invoices",
      invalid: "Shopify orders to Google Sheets",
    },
    textarea: {
      label: "What should SubKit do?",
      placeholder: "Describe the task in one sentence",
      value:
        "Every Monday at 8 a.m., copy last week's new Shopify orders to Google Sheets and send me a summary.",
    },
    radio: {
      label: "Trigger",
      manual: "Manual",
      schedule: "Schedule",
      webhook: "Webhook",
      scheduleNote: "Every Monday at 8:00",
      webhookNote: "On new order",
    },
    switch: { label: "Workflow active" },
    toggle: { bold: "Bold", pin: "Pin" },
    stepDots: (current: number, total: number) => `Step ${current} of ${total}`,
    scroll: {
      label: "Recent runs",
      run: (n: number) => `Run ${4800 + n} · Reconcile invoices · succeeded`,
    },
    separator: { left: "Workflows", right: "Connectors" },
    avatar: { initials: "MB", alt: "Mike Bild" },
    progress: { label: "Import running" },
    connectors: ["Gmail", "Lexoffice", "Google Sheets", "Shopify", "Slack"],
  },
};
