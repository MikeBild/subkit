export const SETUP_JOBS = [
  "invoices",
  "dailyNumbers",
  "weekSummary",
  "tickets",
  "prices",
  "payment",
  "morningBrief",
] as const;
export type SetupJob = (typeof SETUP_JOBS)[number];

export function setupJobSlug(job: SetupJob): string {
  return `sample-${job.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
}
