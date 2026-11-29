export const SETUP_JOBS = [
  "invoices",
  "dailyNumbers",
  "weekSummary",
  "tickets",
  "prices",
  "payment",
] as const;
export type SetupJob = (typeof SETUP_JOBS)[number];
