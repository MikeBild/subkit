import { handoverCardOf } from "@shared/device/handover-card.ts";
import { isFinalRunCard } from "@shared/typed-reply.ts";
import type { WorkspaceLanguage } from "@shared/workspace-language.ts";
import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import type { ResolvedPrincipal } from "../../auth/types.ts";
import type { Executor } from "../../db/client.ts";
import {
  conversationElicitations,
  conversationMessages,
  conversations,
  conversationToolCalls,
  executions,
  fileLinks,
} from "../../db/schema/index.ts";
import { heldExecutionIds } from "../../execution/index.ts";
import {
  extractFileSentinels,
  showLinkedFileSentinels,
  stripFileSentinelsForDisplay,
} from "../../files/sentinel.ts";
import { loadDraft } from "../draft.ts";
import { type ToolCallPolicyView, toolCallPolicyView } from "../instruction-cover/view.ts";
import { readPlaybook } from "../playbook.ts";
import {
  resolvedChoiceAnswer,
  resolvedMultiAnswer,
  resolvedTextAnswer,
} from "../prose-question-answer.ts";
import { buildResumeSummary, shouldShowResumeSummary } from "../resume.ts";
import { interpretConfirmDecision } from "../tools/ask-user/interpret-confirm.ts";
import type {
  ConversationCreatedResource,
  ConversationDetail,
  ConversationMessageRecord,
  ConversationToolCallRecord,
  DraftDocument,
} from "../types.ts";
import { pairConfirmedRunResults } from "./confirmed-run-result.ts";
import { loadOwners, rowToRecord } from "./shared.ts";

function mapContentText(content: unknown, map: (text: string) => string): unknown {
  if (typeof content === "string") return map(content);
  if (content && typeof content === "object" && "text" in content) {
    const obj = content as Record<string, unknown>;
    if (typeof obj.text === "string") {
      return { ...obj, text: map(obj.text) };
    }
  }
  return content;
}

function contentText(content: unknown): string {
  if (typeof content === "string") return content;
  const text = content && typeof content === "object" ? (content as { text?: unknown }).text : null;
  return typeof text === "string" ? text : "";
}

function displayContent(role: string, content: unknown, linked: ReadonlySet<string>): unknown {
  return role === "user"
    ? mapContentText(content, (text) => showLinkedFileSentinels(text, linked))
    : mapContentText(content, stripFileSentinelsForDisplay);
}

async function linkedConversationFileIds(
  exec: Executor,
  tenant_id: string,
  conversation_id: string,
  contents: readonly unknown[],
): Promise<Set<string>> {
  const fids = [
    ...new Set(contents.flatMap((content) => extractFileSentinels(contentText(content)))),
  ];
  if (fids.length === 0) return new Set();
  const rows = await exec
    .select({ file_id: fileLinks.file_id })
    .from(fileLinks)
    .where(
      and(
        eq(fileLinks.tenant_id, tenant_id),
        eq(fileLinks.resource_type, "conversation"),
        eq(fileLinks.resource_id, conversation_id),
        inArray(
          fileLinks.file_id,
          fids.map((fid) => fid.slice("fid_".length)),
        ),
      ),
    );
  return new Set(rows.map((r) => `fid_${r.file_id}`));
}

function approvedCallOutcome(
  tool: string,
  stored: string | null,
): ConversationToolCallRecord["outcome"] {
  if (tool.startsWith("ask_user_")) return "ok";
  return stored === "ok" || stored === "error" ? stored : null;
}

function historySafeToolPayload(tool: string, value: unknown): unknown {
  return tool === "inspect_playbook" || tool === "update_playbook" ? { redacted: true } : value;
}

const CHOICE_TOOLS = new Set(["ask_user_choice", "ask_user_multi"]);
const ANSWERED_QUESTION_TOOLS = new Set(["ask_user_text", "ask_user_choice", "ask_user_multi"]);

function answerTranscriptText(
  answer: Parameters<typeof resolvedChoiceAnswer>[0] & { tool_name: string },
): string | null {
  return resolvedTextAnswer(answer) ?? resolvedChoiceAnswer(answer) ?? resolvedMultiAnswer(answer);
}

interface ClosedElicitation {
  readonly id: string;
  readonly status: string;
  readonly decision_reason: string | null;
}

function closedOutput<T extends ClosedElicitation>(
  closed: T | undefined,
  resolvedStatus?: (closed: T) => string,
): Record<string, unknown> {
  if (!closed) return {};
  return {
    status: closed.status === "resolved" && resolvedStatus ? resolvedStatus(closed) : closed.status,
    elicitation_id: closed.id,
    ...(closed.status === "timeout" && closed.decision_reason
      ? { reason: closed.decision_reason }
      : {}),
  };
}

function policyField(confirmation_data: unknown): { policy?: ToolCallPolicyView } {
  const policy = toolCallPolicyView(confirmation_data);
  return policy ? { policy } : {};
}

export async function getConversation(
  tenant_id: string,
  id: string,
  exec: Executor,
  principal?: ResolvedPrincipal,
  locale?: WorkspaceLanguage,
): Promise<ConversationDetail | null> {
  const rows = await exec
    .select()
    .from(conversations)
    .where(and(eq(conversations.tenant_id, tenant_id), eq(conversations.id, id)))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  const msgs = await exec
    .select()
    .from(conversationMessages)
    .where(
      and(
        eq(conversationMessages.tenant_id, tenant_id),
        eq(conversationMessages.conversation_id, id),
      ),
    )
    .orderBy(
      asc(conversationMessages.created_at),
      sql`${conversationMessages.seq} ASC NULLS FIRST`,
    );
  const calls = await exec
    .select()
    .from(conversationToolCalls)
    .where(
      and(
        eq(conversationToolCalls.tenant_id, tenant_id),
        eq(conversationToolCalls.conversation_id, id),
      ),
    )
    .orderBy(
      asc(conversationToolCalls.created_at),
      sql`${conversationToolCalls.seq} ASC NULLS FIRST`,
    );
  const draft = await loadDraft(tenant_id, id, exec);
  const answeredElicitations = await exec
    .select()
    .from(conversationElicitations)
    .where(
      and(
        eq(conversationElicitations.tenant_id, tenant_id),
        eq(conversationElicitations.conversation_id, id),
        or(
          and(
            eq(conversationElicitations.status, "resolved"),
            inArray(conversationElicitations.tool_name, ["ask_user_text", "ask_user_choice"]),
          ),
          and(
            inArray(conversationElicitations.status, ["resolved", "cancelled", "timeout"]),
            inArray(conversationElicitations.tool_name, [
              "ask_user_confirm",
              "ask_user_choice",
              "ask_user_multi",
              "ask_user_form",
            ]),
          ),
        ),
      ),
    );
  const textAnswers = answeredElicitations.filter(
    (answer) =>
      answer.tool_name === "ask_user_text" ||
      answer.tool_name === "ask_user_choice" ||
      (answer.tool_name === "ask_user_multi" && answer.status === "resolved"),
  );
  const closedChoices = new Map(
    answeredElicitations.flatMap((answer) =>
      CHOICE_TOOLS.has(answer.tool_name) &&
      handoverCardOf(answer.input) === null &&
      answer.tool_call_id &&
      answer.status !== "resolved"
        ? [[answer.tool_call_id, answer] as const]
        : [],
    ),
  );
  const closedForms = new Map(
    answeredElicitations.flatMap((answer) =>
      answer.tool_name === "ask_user_form" && answer.tool_call_id
        ? [
            [
              answer.tool_call_id,
              {
                id: answer.id,
                status:
                  answer.status === "resolved" &&
                  interpretConfirmDecision(answer.output) === "declined"
                    ? "cancelled"
                    : answer.status,
                decision_reason: answer.decision_reason,
              },
            ] as const,
          ]
        : [],
    ),
  );
  const confirmations = new Map(
    answeredElicitations.flatMap((answer) =>
      answer.tool_name === "ask_user_confirm" && answer.tool_call_id
        ? [
            [
              answer.tool_call_id,
              {
                ...answer,
                accepted:
                  answer.status === "resolved" &&
                  interpretConfirmDecision(answer.output) === "confirmed",
              },
            ] as const,
          ]
        : [],
    ),
  );
  const confirmedRuns = pairConfirmedRunResults(
    calls,
    (id) => confirmations.get(id)?.accepted === true,
  );
  const transcriptMessages = [
    ...msgs,
    ...textAnswers.flatMap((answer) => {
      const text = answerTranscriptText(answer);
      return text === null
        ? []
        : [
            {
              id: answer.id,
              conversation_id: id,
              role: "user",
              content: { text },
              model: null,
              created_at: answer.decided_at ?? answer.updated_at,
            },
          ];
    }),
  ].sort((a, b) => a.created_at.getTime() - b.created_at.getTime());
  const answeredTextCalls = new Map(
    textAnswers.flatMap((answer) =>
      answer.tool_call_id &&
      (answer.tool_name === "ask_user_multi" || answerTranscriptText(answer) !== null)
        ? [[answer.tool_call_id, answer.id] as const]
        : [],
    ),
  );
  const conversationRecord = rowToRecord(row);
  const pendingElicitationRows = await exec
    .select()
    .from(conversationElicitations)
    .where(
      and(
        eq(conversationElicitations.tenant_id, tenant_id),
        eq(conversationElicitations.conversation_id, id),
        eq(conversationElicitations.status, "pending"),
      ),
    )
    .orderBy(desc(conversationElicitations.created_at))
    .limit(1);
  const pendingElicitation = pendingElicitationRows[0]
    ? {
        id: pendingElicitationRows[0].id,
        tool_call_id: pendingElicitationRows[0].tool_call_id,
        tool_name: pendingElicitationRows[0].tool_name,
        input: pendingElicitationRows[0].input,
        summary:
          typeof (pendingElicitationRows[0].input as { summary?: unknown })?.summary === "string"
            ? ((pendingElicitationRows[0].input as { summary?: string }).summary ?? null)
            : null,
        expires_at: pendingElicitationRows[0].expires_at.toISOString(),
      }
    : null;
  const [lastConfirm] = await exec
    .select({
      tool_name: conversationElicitations.tool_name,
      input: conversationElicitations.input,
      status: conversationElicitations.status,
      output: conversationElicitations.output,
    })
    .from(conversationElicitations)
    .where(
      and(
        eq(conversationElicitations.tenant_id, tenant_id),
        eq(conversationElicitations.conversation_id, id),
        eq(conversationElicitations.tool_name, "ask_user_confirm"),
      ),
    )
    .orderBy(desc(conversationElicitations.created_at))
    .limit(1);
  const finalRunUnconfirmed =
    lastConfirm !== undefined &&
    isFinalRunCard(lastConfirm) &&
    lastConfirm.status !== "pending" &&
    (lastConfirm.output as { confirmed?: unknown } | null)?.confirmed !== true;
  const liveTest = draft?.session?.live_test;
  const [liveTestExecution] = liveTest
    ? await exec
        .select({ execution_id: executions.id, status: executions.status })
        .from(executions)
        .where(
          and(
            eq(executions.tenant_id, tenant_id),
            eq(executions.idempotency_key, liveTest.idempotency_key),
          ),
        )
        .limit(1)
    : [];
  const resumeSummary = shouldShowResumeSummary({
    conversation: conversationRecord,
    draft,
    pendingElicitation,
  })
    ? buildResumeSummary({
        conversation: conversationRecord,
        draft,
        pendingElicitation,
        finalRunUnconfirmed,
        liveTestExecution: liveTestExecution
          ? {
              execution_id: liveTestExecution.execution_id,
              status: liveTestExecution.status,
              held:
                liveTestExecution.status === "succeeded" &&
                (await heldExecutionIds(exec, tenant_id, [liveTestExecution.execution_id])).size >
                  0,
            }
          : null,
      })
    : null;
  const owners = await loadOwners(tenant_id, [conversationRecord.owner_id], exec);
  const linkedFiles = await linkedConversationFileIds(
    exec,
    tenant_id,
    id,
    transcriptMessages.filter((m) => m.role === "user").map((m) => m.content),
  );
  return {
    conversation: conversationRecord,
    owner: (conversationRecord.owner_id && owners.get(conversationRecord.owner_id)) || null,
    created_resources: collectCreatedResources(draft, calls),
    messages: transcriptMessages.map(
      (m): ConversationMessageRecord => ({
        id: m.id,
        conversation_id: m.conversation_id,
        role: m.role as ConversationMessageRecord["role"],
        content: displayContent(m.role, m.content, linkedFiles),
        model: m.model,
        created_at: m.created_at.toISOString(),
      }),
    ),
    tool_calls: calls.map(
      (c): ConversationToolCallRecord => ({
        id: c.id,
        conversation_id: c.conversation_id,
        tool: c.tool,
        input: historySafeToolPayload(c.tool, c.input),
        output: confirmedRuns.has(c.id)
          ? confirmedRuns.get(c.id)?.output
          : closedForms.has(c.id) &&
              (c.tool === "ask_user_form" ||
                ((c.outcome === "pending" || c.outcome === null) &&
                  closedForms.get(c.id)?.status !== "resolved"))
            ? closedOutput(closedForms.get(c.id))
            : ANSWERED_QUESTION_TOOLS.has(c.tool) && answeredTextCalls.has(c.id)
              ? { status: "resolved", elicitation_id: answeredTextCalls.get(c.id) }
              : closedChoices.has(c.id)
                ? closedOutput(closedChoices.get(c.id))
                : confirmations.has(c.id)
                  ? closedOutput(confirmations.get(c.id), (closed) =>
                      closed.accepted ? "resolved" : "declined",
                    )
                  : historySafeToolPayload(c.tool, c.output),
        approval_required: c.approval_required,
        created_at: c.created_at.toISOString(),
        parent_message_id: c.parent_message_id,
        confirmation_state: c.confirmation_state,
        ...policyField(c.confirmation_data),
        approved_at: c.approved_at ? c.approved_at.toISOString() : null,
        outcome: confirmedRuns.has(c.id)
          ? (confirmedRuns.get(c.id)?.outcome as ConversationToolCallRecord["outcome"])
          : closedForms.has(c.id) &&
              (c.tool === "ask_user_form" ||
                ((c.outcome === "pending" || c.outcome === null) &&
                  closedForms.get(c.id)?.status !== "resolved"))
            ? closedForms.get(c.id)?.status === "resolved"
              ? "ok"
              : "denied"
            : ANSWERED_QUESTION_TOOLS.has(c.tool) && answeredTextCalls.has(c.id)
              ? "ok"
              : closedChoices.has(c.id)
                ? "denied"
                : confirmations.has(c.id)
                  ? confirmations.get(c.id)?.accepted
                    ? approvedCallOutcome(c.tool, c.outcome)
                    : "denied"
                  : ((c.outcome as ConversationToolCallRecord["outcome"]) ?? null),
      }),
    ),
    draft,
    playbook: principal
      ? await readPlaybook(exec, {
          tenant_id,
          conversation_id: id,
          principal,
          ...(locale ? { locale } : {}),
        })
      : null,
    resume_summary: resumeSummary,
  };
}

function collectCreatedResources(
  draft: DraftDocument | null,
  calls: Array<{ tool: string; output: unknown; created_at: Date }>,
): ConversationCreatedResource[] {
  const out: ConversationCreatedResource[] = [];
  for (const ref of draft?.summary?.persisted_resources ?? []) {
    out.push({ kind: ref.kind, id: ref.id, slug: ref.slug, name: ref.name, at: ref.saved_at });
  }
  const seen = new Set<string>();
  for (const call of calls) {
    if (call.tool !== "run_workflow" && !call.tool.startsWith("wf_")) continue;
    const output = call.output as {
      execution_id?: unknown;
      data?: { execution_id?: unknown };
    } | null;
    const id =
      typeof output?.execution_id === "string"
        ? output.execution_id
        : typeof output?.data?.execution_id === "string"
          ? output.data.execution_id
          : null;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({
      kind: "execution",
      id,
      slug: call.tool.startsWith("wf_") ? call.tool.slice(3) : null,
      name: null,
      at: call.created_at.toISOString(),
    });
  }
  return out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
