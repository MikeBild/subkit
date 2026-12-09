import type { ResultPayload } from "../catalog/result.ts";
import type { VaultItemView } from "../catalog/vault.ts";

const PDF =
  "data:application/pdf;base64,JVBERi0xLjQKMSAwIG9iago8PC9UeXBlL0NhdGFsb2cvUGFnZXMgMiAwIFI+PgplbmRvYmoKMiAwIG9iago8PC9UeXBlL1BhZ2VzL0tpZHNbMyAwIFJdL0NvdW50IDE+PgplbmRvYmoKMyAwIG9iago8PC9UeXBlL1BhZ2UvUGFyZW50IDIgMCBSL01lZGlhQm94WzAgMCAyMDAgMTAwXT4+CmVuZG9iagp0cmFpbGVyCjw8L1Jvb3QgMSAwIFI+PgolJUVPRgo=";
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAICAIAAAB/FOjAAAAAGElEQVR4nGOQ87+GFQnsbMSKGEY10EIDAKaMo0ERWfJrAAAAAElFTkSuQmCC";

const invoices = Array.from({ length: 240 }, (_, index) => ({
  id: `INV-${String(1000 + index)}`,
  customer: ["Acme GmbH", "Globex", "Initech", "Umbrella"][index % 4] ?? "Acme GmbH",
  amount: Math.round((120 + index * 17.35) * 100) / 100,
  paid: index % 3 !== 0,
  due: `2026-${String((index % 12) + 1).padStart(2, "0")}-15`,
  tags: index % 5 === 0 ? ["urgent", "eu"] : [],
  contact: { name: "Kim Lee", email: "kim@example.com" },
}));

export const RESULT_SAMPLES = {
  record: {
    mime: "application/json",
    data: {
      datum: "2026-12-08",
      wetterlage: "Leichter Regen",
      tiefsttemperatur_c: 0.7,
      hoechsttemperatur_c: 6.1,
      maximale_niederschlagswahrscheinlichkeit_prozent: 100,
    },
  },
  nested: {
    mime: "application/json",
    name: "order.json",
    data: {
      id: "ord_7",
      customer: { name: "Acme GmbH", city: "Berlin" },
      lines: [
        { sku: "A-1", quantity: 2 },
        { sku: "B-4", quantity: 1 },
      ],
      shipping: { carrier: "DHL", tracking: "00340434161094042557" },
    },
  },
  object: {
    mime: "application/json",
    name: "customer.json",
    data: {
      id: "cus_1042",
      name: "Acme GmbH",
      active: true,
      revenue: 18250.5,
      since: "2024-03-01",
      address: { street: "Main Street 1", city: "Berlin", country: "DE" },
      contacts: [
        { name: "Kim Lee", role: "Finance" },
        { name: "Sam Roe", role: "IT" },
      ],
      notes: null,
    },
  },
  table: { name: "invoices.json", data: invoices },
  series: {
    name: "Revenue per month",
    data: ["2026-07-01", "2026-08-01", "2026-09-01", "2026-10-01", "2026-11-01"].map(
      (month, index) => ({ month, revenue: 9800 + index * 1350, costs: 6200 + index * 410 }),
    ),
  },
  scalar: { name: "Open amount", data: 18250.5, currency: "EUR" },
  date: { name: "Next run", data: "2026-12-08T07:00:00Z" },
  csv: {
    mime: "text/csv",
    name: "contacts.csv",
    data: 'name,email,city\nKim Lee,kim@example.com,Berlin\nSam Roe,sam@example.com,"Hamburg, Altona"\nAlex Kay,alex@example.com,Munich',
  },
  sheets: {
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    name: "budget.xlsx",
    sheets: [
      {
        name: "Q3",
        rows: [
          { item: "Licenses", planned: 1200, actual: 1180 },
          { item: "Travel", planned: 800, actual: 950 },
        ],
      },
      {
        name: "Q4",
        rows: [
          { item: "Licenses", planned: 1250, actual: 1240 },
          { item: "Hardware", planned: 3000, actual: 2875 },
        ],
      },
    ],
  },
  xml: {
    mime: "application/xml",
    name: "order.xml",
    data: '<?xml version="1.0"?><order id="7781" currency="EUR"><customer>Acme GmbH</customer><items><item sku="A-1" qty="2">Cable</item><item sku="B-9" qty="1">Router</item></items><total>149.90</total></order>',
  },
  html: {
    mime: "text/html",
    name: "newsletter.html",
    data: '<!doctype html><html><body><h1>December update</h1><p>Three new connectors and faster runs.</p><img src="https://tracker.example/pixel.gif" alt=""><script>document.body.innerHTML="pwned"</script></body></html>',
  },
  markdown: {
    mime: "text/markdown",
    name: "summary.md",
    data: "# Weekly summary\n\n- 42 runs, 2 failed\n- Slowest step: **Jira** (3.4 s)\n\n| Day | Runs |\n|---|---|\n| Mon | 8 |\n| Tue | 6 |",
  },
  pdf: { mime: "application/pdf", file: { url: PDF, name: "invoice-7781.pdf", size: 1840 } },
  image: { file: { url: PNG, name: "chart.png", mime: "image/png", size: 92 } },
  audio: {
    file: { url: "https://example.com/standup.mp3", name: "standup.mp3", mime: "audio/mpeg" },
  },
  video: { file: { url: "https://example.com/demo.mp4", name: "demo.mp4", mime: "video/mp4" } },
  file: {
    file: {
      url: "https://example.com/export.zip",
      name: "export.zip",
      mime: "application/zip",
      size: 4_718_592,
    },
  },
  text: { data: "Run finished without output changes." },
} as const satisfies Record<string, ResultPayload>;

export const RECORD_OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    datum: { type: "string", "x-title": { de: "Datum", en: "Date" } },
    wetterlage: { type: "string", "x-title": { de: "Wetterlage", en: "Conditions" } },
    tiefsttemperatur_c: { type: "number", "x-title": { de: "Tiefsttemperatur", en: "Low" } },
    hoechsttemperatur_c: {
      type: "number",
      "x-title": { de: "H\u00f6chsttemperatur", en: "High" },
    },
    maximale_niederschlagswahrscheinlichkeit_prozent: {
      type: "number",
      "x-title": { de: "Regenrisiko", en: "Chance of rain" },
    },
  },
} as const;

export const VAULT_SAMPLES = {
  card: {
    id: "v-card",
    name: "company-visa",
    kind: "card",
    metadata: { brand: "visa", last4: "4242", exp_month: 8, exp_year: 2028 },
    lastUsedAt: "2026-12-04T09:12:00Z",
  },
  bank_account: {
    id: "v-bank",
    name: "payroll-account",
    kind: "bank_account",
    metadata: { iban_last4: "3000", country: "DE" },
  },
  api_key: {
    id: "v-key",
    name: "anthropic",
    kind: "api_key",
    description: "AI connection",
    metadata: { provider: "Anthropic" },
    lastUsedAt: "2026-12-05T08:00:00Z",
  },
  login: {
    id: "v-login",
    name: "jira-bot",
    kind: "login",
    metadata: { username_hint: "bot@acme.example", has_totp: true },
  },
  oauth: {
    id: "v-oauth",
    name: "gmail",
    kind: "oauth",
    metadata: {
      provider: "Google",
      username_hint: "team@acme.example",
      scopes: ["gmail.readonly", "gmail.send", "calendar.events"],
    },
  },
  certificate: {
    id: "v-cert",
    name: "mtls-client",
    kind: "certificate",
    metadata: {
      subject: "CN=subkit-client,O=Acme GmbH",
      issuer: "CN=Acme Root CA",
      not_after: "2026-12-20",
    },
  },
  identity: {
    id: "v-identity",
    name: "passport",
    kind: "identity",
    metadata: { label_hint: "K. L." },
  },
  address: {
    id: "v-address",
    name: "home-address",
    kind: "address",
    metadata: { city: "Berlin", country: "DE" },
  },
  note: { id: "v-note", name: "recovery-codes", kind: "note", metadata: { label_hint: "GitHub" } },
} as const satisfies Record<string, VaultItemView>;

export const VAULT_REVEALED: Readonly<Record<keyof typeof VAULT_SAMPLES, Record<string, string>>> =
  {
    card: { number: "4242 4242 4242 4242", holder: "Kim Lee" },
    bank_account: { iban: "DE89 3704 0044 0532 0130 00", bic: "COBADEFFXXX", holder: "Acme GmbH" },
    api_key: { token: "sk-ant-demo-0000000000000000" },
    login: { username: "bot@acme.example", password: "correct-horse-battery" },
    oauth: { token: "oauth-example-access-token" },
    certificate: { privateKey: "-----BEGIN PRIVATE KEY-----\nMIIEv…\n-----END PRIVATE KEY-----" },
    identity: { fullName: "Kim Lee", birthDate: "1990-04-12", documentNumber: "C01X00T47" },
    address: { street: "Main Street 1", postalCode: "10115" },
    note: { text: "1. abcd-efgh\n2. ijkl-mnop" },
  };
