import { isEngineError } from "@cli-core/errors";
import { printJson } from "@cli-core/format";
import { defineCommand } from "citty";
import pc from "picocolors";
import { resolveProfile } from "../config.ts";
import { type AttentionItem, type DigestAttention, EngineClient } from "../engine-client.ts";
import { cockpitIntakeUrl, terminalText } from "../lib/intake-review.ts";
import { attentionItemSummary, unreadAttentionSources } from "../lib/operator-digest.ts";

interface ReviewRow {
  kind: "patch_candidate" | "skill_candidate" | "failed_execution";
  id: string;
  summary: string;
  status?: string | undefined;
  created_at?: string | undefined;
  action?: string | undefined;
}

interface CandidateRows {
  patchRows: ReviewRow[];
  skillRows: ReviewRow[];
  failedRows: ReviewRow[];
}

type AttentionRow = AttentionItem & { summary: string; action: string };

function patchWorkflow(item: AttentionItem): string | null {
  return item.counts.patches && item.subject?.kind === "workflow" ? item.subject.id : null;
}

function withoutSnoozed(rows: CandidateRows, snoozed: readonly AttentionItem[]): CandidateRows {
  const patched = new Set(snoozed.map(patchWorkflow));
  const failing = new Set(
    snoozed.map((item) =>
      item.counts.failures && item.subject?.kind === "workflow" ? item.subject.id : null,
    ),
  );
  return {
    patchRows: rows.patchRows.filter((row) => !patched.has(row.summary)),
    skillRows: snoozed.some((item) => item.reason === "skills_proposed") ? [] : rows.skillRows,
    failedRows: rows.failedRows.filter((row) => !failing.has(row.summary)),
  };
}

function shownAsCandidate(item: AttentionItem, rows: CandidateRows): boolean {
  if (item.reason === "skills_proposed")
    return rows.skillRows.length >= (item.counts.skills ?? Number.POSITIVE_INFINITY);
  if (item.reason !== "patch_proposed") return false;
  const workflowId = patchWorkflow(item);
  const listed = rows.patchRows.filter((row) => row.summary === workflowId).length;
  return listed >= (item.counts.patches ?? Number.POSITIVE_INFINITY);
}

function primaryAction(item: AttentionItem): AttentionItem["actions"][number] | undefined {
  return item.actions.find((action) => action.primary) ?? item.actions[0];
}

function str(v: unknown): string | undefined {
  return typeof v === "string" && v.length > 0 ? v : undefined;
}

const reviewCommand = defineCommand({
  meta: {
    name: "review",
    description:
      "Everything that needs your attention: open Inbox items, pending patch candidates, proposed skill candidates, and recent failed executions.",
  },
  args: {
    limit: {
      type: "string",
      description: "Max rows per candidate and execution section; open Inbox items are never cut",
      default: "10",
    },
    json: { type: "boolean", description: "JSON output", default: false },
  },
  async run({ args }) {
    const { engine_url, api_key, active_tenant_id } = resolveProfile();
    const client = new EngineClient({ engine_url, api_key, tenant: active_tenant_id });
    const limit = Number(args.limit) || 10;
    const jsonMode = Boolean(args.json);

    const skipped: string[] = [];
    const unread: Array<{ source: string; cause: string | null }> = [];

    function noteFailure(source: string, err: unknown): void {
      unread.push({ source, cause: err instanceof Error ? err.message : String(err) });
    }

    async function readAttention(): Promise<DigestAttention | null> {
      try {
        return await client.getAttention();
      } catch (err) {
        noteFailure("attention", err);
        return null;
      }
    }

    async function safeList<T>(label: string, fn: () => Promise<{ items: T[] }>): Promise<T[]> {
      try {
        const { items } = await fn();
        return Array.isArray(items) ? items : [];
      } catch (err) {
        if (isEngineError(err) && err.status === 403) skipped.push(`${label}: ${err.message}`);
        else noteFailure(label, err);
        return [];
      }
    }

    const [attention, patchItems, skillItems, failedItems] = await Promise.all([
      readAttention(),
      safeList("patch-candidates", () => client.listPatchCandidates({ limit, reviewable: "true" })),
      safeList("skill-candidates", () => client.listSkillCandidates({ limit, status: "proposed" })),
      safeList("executions", () => client.listExecutions({ limit, status: "failed" })),
    ]);

    const allPatchRows: ReviewRow[] = patchItems.map((it) => {
      const id = str(it.id) ?? "(unknown)";
      return {
        kind: "patch_candidate" as const,
        id,
        summary: str(it.workflow_id) ?? "(patch candidate)",
        status: str(it.status),
        created_at: str(it.created_at),
        action: `subkit patch-candidates approve ${id}`,
      };
    });

    const allSkillRows: ReviewRow[] = skillItems.map((it) => {
      const id = str(it.id) ?? "(unknown)";
      return {
        kind: "skill_candidate" as const,
        id,
        summary: str(it.title) ?? "(skill candidate)",
        status: str(it.status),
        created_at: str(it.created_at),
        action: `subkit skill-candidates approve ${id}`,
      };
    });

    const allFailedRows: ReviewRow[] = failedItems.map((it) => {
      const id = str(it.id) ?? "(unknown)";
      return {
        kind: "failed_execution" as const,
        id,
        summary: str(it.workflow_id) ?? "(execution)",
        status: str(it.status) ?? "failed",
        created_at: str(it.started_at) ?? str(it.created_at),
        action: `subkit executions get ${id}`,
      };
    });

    if (attention) {
      for (const source of unreadAttentionSources({ attention })) {
        unread.push({ source, cause: null });
      }
    }
    if (unread.length > 0) process.exitCode = 1;

    const rows = withoutSnoozed(
      { patchRows: allPatchRows, skillRows: allSkillRows, failedRows: allFailedRows },
      attention?.snoozed ?? [],
    );
    const { patchRows, skillRows, failedRows } = rows;
    const attentionRows: AttentionRow[] = (attention?.items ?? [])
      .filter((item) => !shownAsCandidate(item, rows))
      .map((item) => {
        const href = primaryAction(item)?.href;
        return {
          ...item,
          summary: attentionItemSummary(item),
          action: href ? `${client.base}${href}` : cockpitIntakeUrl(client),
        };
      });
    const total = patchRows.length + skillRows.length + failedRows.length + attentionRows.length;

    if (jsonMode) {
      const notes = [
        ...unread.map(({ source, cause }) => `${source}: ${cause ?? "could not be read"}`),
        ...skipped,
      ];
      printJson({
        patch_candidates: patchRows,
        skill_candidates: skillRows,
        failed_executions: failedRows,
        attention: attentionRows,
        total,
        ...(notes.length > 0 ? { notes } : {}),
      });
      return;
    }

    function writeNotes(): void {
      for (const { source, cause } of unread) {
        const why = cause ? ` (${terminalText(cause)})` : "";
        process.stderr.write(`${pc.red("could not read:")} ${source}${why}\n`);
      }
      for (const note of skipped)
        process.stderr.write(`${pc.dim("note:")} ${terminalText(note)}\n`);
    }

    if (total === 0) {
      process.stdout.write(
        unread.length > 0
          ? `${pc.yellow("Review incomplete.")} No open items in what could be read.\n`
          : `${pc.green("Nothing needs your attention.")} Inbox zero.\n`,
      );
      writeNotes();
      return;
    }

    process.stdout.write(
      `${pc.bold("Needs your attention")} — ${total} item${total === 1 ? "" : "s"}\n`,
    );

    function section(title: string, rows: ReviewRow[], actionVerb: string): void {
      if (rows.length === 0) return;
      process.stdout.write(`\n${pc.cyan(title)} (${rows.length})\n`);
      for (const r of rows) {
        const when = r.created_at ? ` ${pc.dim(r.created_at)}` : "";
        process.stdout.write(`  ${pc.bold(r.id)}  ${r.summary}${when}\n`);
        if (r.action) {
          process.stdout.write(`    ${pc.dim(`${actionVerb}:`)} ${r.action}\n`);
        }
      }
    }

    if (attentionRows.length > 0) {
      process.stdout.write(`\n${pc.cyan("Open Inbox items")} (${attentionRows.length})\n`);
      for (const row of attentionRows) {
        const when = row.since ? ` ${pc.dim(row.since)}` : "";
        const verb = (primaryAction(row)?.verb ?? "open").replace(/_/g, " ");
        process.stdout.write(`  ${terminalText(row.summary)}${when}\n`);
        process.stdout.write(`    ${pc.dim(`${verb}:`)} ${row.action}\n`);
      }
    }
    section("Pending patch candidates", patchRows, "approve");
    section("Proposed skill candidates", skillRows, "approve");
    section("Recent failed executions", failedRows, "inspect");

    writeNotes();
  },
});

export { reviewCommand };
