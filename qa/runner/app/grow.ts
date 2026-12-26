import type { GithubClient } from "../adapters/github.ts";
import type { SofakitClient } from "../adapters/sofakit.ts";
import type { Catalog } from "../core/catalog.ts";
import {
  type GrowBatch,
  issueTitleOf,
  nextSpecNumber,
  pickJourneys,
  renderSpec,
  requestSummary,
  specPath,
  withoutPassCondition,
} from "../core/grow.ts";

export const GROWTH_LABEL = "journey-growth";

export interface GrowSettings {
  readonly total: number;
  readonly perSpec: number;
  readonly maxOpen: number;
  readonly dryRun: boolean;
}

export interface GrowResult {
  readonly planned: readonly {
    readonly id: string;
    readonly surface: string;
    readonly journeys: readonly string[];
  }[];
  readonly created: readonly number[];
  readonly reason?: string;
}

const JOURNEY_ID = /`([a-z0-9][a-z0-9-]{0,159})`/g;

export async function grow(
  repo: string,
  catalog: Catalog,
  existingSpecs: readonly string[],
  settings: GrowSettings,
  ports: {
    readonly github: GithubClient;
    readonly sofakit: SofakitClient | null;
    readonly log: (line: string) => void;
  },
): Promise<GrowResult> {
  const growth = await ports.github.issuesWithLabel(GROWTH_LABEL);
  const open = growth.filter((issue) => issue.state === "open");
  if (!settings.dryRun && ports.sofakit)
    await approveReviewed(repo, open, ports.sofakit, ports.log);
  const slots = Math.max(0, settings.maxOpen - open.length);
  if (slots === 0)
    return { planned: [], created: [], reason: `${open.length} growth tasks are still open` };
  const skipped = withoutPassCondition(catalog).length;
  if (skipped)
    ports.log(`${skipped} spec-only journeys are skipped: their criteria only repeat the goal`);
  const claimed = new Set(
    open.flatMap((issue) => [...issue.body.matchAll(JOURNEY_ID)].map((match) => match[1]!)),
  );
  const numbers = growth
    .map((issue) => /features\/QA-(\d+)-/.exec(issue.body)?.[0] ?? "")
    .filter(Boolean);
  const batches: GrowBatch[] = [
    ...pickJourneys(catalog, {
      total: Math.min(settings.total, slots * settings.perSpec),
      perSpec: settings.perSpec,
      nextNumber: nextSpecNumber([
        ...existingSpecs,
        ...numbers.map((prefix) => `${prefix}x/spec.md`),
      ]),
      claimed,
    }),
  ].slice(0, slots);
  const planned = batches.map((batch) => ({
    id: batch.id,
    surface: batch.surface,
    journeys: batch.journeys.map((journey) => journey.id),
  }));
  if (settings.dryRun || !ports.sofakit) return { planned, created: [] };
  const created: number[] = [];
  for (const batch of batches) {
    const markdown = renderSpec(batch);
    const written = (await ports.sofakit.callTool("write_spec", {
      repo,
      markdown,
      title: issueTitleOf(batch),
      template: "qa-journey",
      description: requestSummary(batch),
    })) as { number?: number; task?: { number?: number } } | null;
    const draft = written?.task ?? written;
    if (!draft?.number) throw new Error(`write_spec returned no task for ${batch.id}`);
    await ports.github.addLabels(draft.number, [GROWTH_LABEL]);
    created.push(draft.number);
    const approved = await ports.sofakit
      .callTool("approve_spec", { repo, number: draft.number })
      .then(() => true)
      .catch((error: unknown) => {
        ports.log(
          `${batch.id}: task #${draft.number} waits in spec review: ${error instanceof Error ? error.message : error}`,
        );
        return false;
      });
    if (approved)
      ports.log(
        `${batch.id}: task #${draft.number} for ${batch.journeys.length} ${batch.surface} journeys (${specPath(batch)})`,
      );
  }
  return { planned, created };
}

async function approveReviewed(
  repo: string,
  open: readonly { readonly number: number }[],
  sofakit: SofakitClient,
  log: (line: string) => void,
): Promise<void> {
  for (const issue of open) {
    const task = (await sofakit
      .callTool("get_task", { repo, number: issue.number })
      .catch(() => null)) as { status?: string; task?: { status?: string } } | null;
    const status = task?.task?.status ?? task?.status;
    if (status !== "spec-review") continue;
    await sofakit
      .callTool("approve_spec", { repo, number: issue.number })
      .then(() => log(`task #${issue.number}: revised spec approved`))
      .catch((error: unknown) =>
        log(
          `task #${issue.number} still waits in spec review: ${error instanceof Error ? error.message : error}`,
        ),
      );
  }
}
