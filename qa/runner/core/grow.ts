import { type Catalog, type Journey, SURFACES, type Surface } from "./catalog.ts";

export interface GrowBatch {
  readonly id: string;
  readonly surface: Surface;
  readonly journeys: readonly Journey[];
}

export interface GrowRequest {
  readonly total: number;
  readonly perSpec: number;
  readonly nextNumber: number;
  readonly claimed: ReadonlySet<string>;
}

const clean = (value: string | undefined): string => (value ?? "").replace(/\s+/g, " ").trim();

export function hasPassCondition(journey: Journey): boolean {
  const goal = clean(journey.goal);
  return [...(journey.criteria ?? []), journey.expected].some(
    (text) => clean(text) !== "" && clean(text) !== goal,
  );
}

export const withoutPassCondition = (catalog: Catalog): readonly Journey[] =>
  catalog.journeys.filter(
    (journey) => journey.status === "spec-only" && !hasPassCondition(journey),
  );

export function pickJourneys(catalog: Catalog, request: GrowRequest): readonly GrowBatch[] {
  const pools = new Map<Surface, Journey[]>(
    SURFACES.map((surface) => [
      surface,
      catalog.journeys.filter(
        (journey) =>
          journey.surface === surface &&
          journey.status === "spec-only" &&
          hasPassCondition(journey) &&
          !request.claimed.has(journey.id),
      ),
    ]),
  );
  const picked = new Map<Surface, Journey[]>(SURFACES.map((surface) => [surface, []]));
  let remaining = request.total;
  while (remaining > 0) {
    let progressed = false;
    for (const surface of SURFACES) {
      if (remaining === 0) break;
      const next = pools.get(surface)!.shift();
      if (!next) continue;
      picked.get(surface)!.push(next);
      remaining -= 1;
      progressed = true;
    }
    if (!progressed) break;
  }
  const batches: GrowBatch[] = [];
  let number = request.nextNumber;
  for (const surface of SURFACES) {
    const journeys = picked.get(surface)!;
    for (let start = 0; start < journeys.length; start += request.perSpec) {
      batches.push({
        id: `QA-${number}`,
        surface,
        journeys: journeys.slice(start, start + request.perSpec),
      });
      number += 1;
    }
  }
  return batches;
}

export const specPath = (batch: GrowBatch): string =>
  `features/${batch.id}-automate-${batch.surface}-journeys/spec.md`;

export function renderSpec(batch: GrowBatch): string {
  const sections = batch.journeys.map((journey, index) => {
    const criteria = journey.criteria?.length
      ? journey.criteria
      : [journey.expected ?? journey.goal ?? ""];
    return [
      `### ${index + 1}. \`${journey.id}\``,
      "",
      `- Who: ${clean(journey.persona) || "A SubKit user"}`,
      `- Given: ${clean(journey.given) || "A disposable SubKit installation built from the subject under test"}`,
      `- When: ${clean(journey.action) || clean(journey.goal)}`,
      `- Read back through: ${clean(journey.channel) || "a second, independent surface"}`,
      "- Then:",
      ...criteria.map((criterion) => `  - ${clean(criterion)}`),
    ].join("\n");
  });
  const acs = batch.journeys.map(
    (journey, index) =>
      `- AC-${index + 1}: \`${journey.id}\` runs in a suite listed in \`qa/journeys/catalog.json\`, reads its effect back through an independent channel and reports \`passed\` on the current \`main\`, or \`failed\` with the observed behaviour when SubKit violates a criterion above.`,
  );
  return [
    `# ${batch.id}: Automate ${batch.journeys.length} ${batch.surface} journeys`,
    "",
    "## Summary",
    "",
    `Turn ${batch.journeys.length} specified ${batch.surface} journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in \`qa/journeys/${batch.surface}/<journey>.md\`.`,
    "",
    "## User stories",
    "",
    `- As a SubKit maintainer I want the ${batch.surface} journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.`,
    "",
    "## Journeys",
    "",
    ...sections.flatMap((section) => [section, ""]),
    "## Rules",
    "",
    "- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.",
    "- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.",
    "- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.",
    "- When SubKit violates a criterion, keep the journey, set `status` to `known-failing`, describe the defect in `reason` and set `issue` to the number of the GitHub issue that tracks it. Never weaken a criterion to make a journey pass.",
    "- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.",
    "- Write every new or changed journey text in English.",
    "- Do not change product code under `apps/`, `packages/` or `scripts/`.",
    "",
    "## Acceptance criteria",
    "",
    ...acs,
    `- AC-${acs.length + 1}: \`bun qa/runner/cli.ts run --target main --only <id>\` runs each journey locally and writes its verdict.`,
    "",
    "## Edge cases",
    "",
    "- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.",
    "",
    "## Out of scope",
    "",
    "- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.",
    "",
    "## Open questions",
    "",
    "- None.",
    "",
  ].join("\n");
}

export function requestSummary(batch: GrowBatch): string {
  return `The daily journey growth picked ${batch.journeys.length} specified ${batch.surface} journeys that have no harness yet: ${batch.journeys
    .map((journey) => `\`${journey.id}\``)
    .join(", ")}.`;
}

export const issueTitleOf = (batch: GrowBatch): string =>
  `${batch.id}: Automate ${batch.journeys.length} ${batch.surface} journeys`;

export function nextSpecNumber(existing: readonly string[]): number {
  const numbers = existing
    .map((path) => /features\/QA-(\d+)-/.exec(path)?.[1])
    .filter(Boolean)
    .map(Number);
  return numbers.length ? Math.max(...numbers) + 1 : 1;
}
