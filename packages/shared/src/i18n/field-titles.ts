export type FieldLocale = "de" | "en";

export const FIELD_WORDS: Record<FieldLocale, Readonly<Record<string, string>>> = {
  en: {
    address: "Address",
    amount: "Amount",
    api: "API",
    company: "Company",
    count: "Count",
    credential: "Credential",
    currency: "Currency",
    date: "Date",
    days: "Days",
    description: "Description",
    due: "Due",
    email: "Email",
    end: "End",
    id: "ID",
    key: "Key",
    language: "Language",
    message: "Message",
    name: "Name",
    note: "Note",
    owner: "Owner",
    password: "Password",
    period: "Period",
    phone: "Phone",
    recipient: "Recipient",
    report: "Report",
    sender: "Sender",
    start: "Start",
    subject: "Subject",
    time: "Time",
    title: "Title",
    token: "Token",
    topic: "Topic",
    url: "URL",
  },
  de: {
    address: "Adresse",
    amount: "Betrag",
    api: "API",
    company: "Firma",
    count: "Anzahl",
    credential: "Zugangsdaten",
    currency: "Währung",
    date: "Datum",
    days: "Tage",
    description: "Beschreibung",
    due: "Fälligkeit",
    email: "E-Mail",
    end: "Ende",
    id: "ID",
    key: "Schlüssel",
    language: "Sprache",
    message: "Nachricht",
    name: "Name",
    note: "Notiz",
    owner: "Inhaber",
    password: "Passwort",
    period: "Zeitraum",
    phone: "Telefon",
    recipient: "Empfänger",
    report: "Bericht",
    sender: "Absender",
    start: "Beginn",
    subject: "Betreff",
    time: "Uhrzeit",
    title: "Titel",
    token: "Token",
    topic: "Thema",
    url: "URL",
  },
};

const MACHINE_KEY = /^[a-z0-9]+(?:[_.-][a-z0-9]+)+$|^[a-z]+[A-Z][A-Za-z0-9]*$/;

export function isMachineKey(text: string): boolean {
  return MACHINE_KEY.test(text.trim());
}

const capitalize = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
const isAcronym = (word: string) => word.length > 1 && word === word.toUpperCase();

export function humanizeFieldKey(key: string, locale: FieldLocale): string {
  const parts = key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[\s_.-]+/)
    .filter(Boolean)
    .map((part) => part.toLowerCase());
  if (parts.length === 0) return key;
  const words = parts.map((part) => FIELD_WORDS[locale][part] ?? part);
  if (locale === "de") return words.map(capitalize).join("-");
  return words
    .map((word, index) =>
      isAcronym(word) ? word : index === 0 ? capitalize(word) : word.toLowerCase(),
    )
    .join(" ");
}

export function fieldTitle(
  field: { name: string; label?: string | null },
  locale: FieldLocale,
): string {
  const label = field.label?.trim();
  if (label && label !== field.name && !isMachineKey(label)) return label;
  return humanizeFieldKey(field.name, locale);
}

export function titledFormInput(input: unknown, locale: FieldLocale): unknown {
  if (!input || typeof input !== "object" || Array.isArray(input)) return input;
  const fields = (input as { fields?: unknown }).fields;
  if (!Array.isArray(fields)) return input;
  return {
    ...input,
    fields: fields.map((field) => {
      if (!field || typeof field !== "object" || typeof field.name !== "string") return field;
      const title = fieldTitle(field, locale);
      return title === field.label ? field : { ...field, label: title };
    }),
  };
}
