import type { SetupJob } from "../setup-jobs.ts";

export const SETUP_JOB_TITLES = {
  invoices: { de: "Rechnungen ablegen", en: "File invoices" },
  dailyNumbers: { de: "Tageszahlen per Mail", en: "Daily numbers by email" },
  weekSummary: { de: "Woche zusammenfassen", en: "Summarize the week" },
  tickets: { de: "Offene Tickets auflisten", en: "List open tickets" },
  prices: { de: "Preisseite beobachten", en: "Watch the pricing page" },
  payment: { de: "Nach Zahlung Zugang freischalten", en: "Unlock access after payment" },
  morningBrief: { de: "Morgen-Briefing", en: "Morning brief" },
} as const satisfies Record<SetupJob, Record<"de" | "en", string>>;

export const SETUP_SAMPLE_COPY = {
  de: {
    prefix: "Beispieldaten",
    description:
      "Verarbeitet die mitgelieferten Beispieldaten lokal. Externe Dienste und Konten bleiben unberührt.",
  },
  en: {
    prefix: "Sample data",
    description:
      "Processes the included sample records locally without accessing external services or accounts.",
  },
} as const;
