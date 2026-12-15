import { findPlaceholderDestinations } from "../src/workflows/destination-placeholders.ts";
import type { ProviderFault } from "./faults.ts";

export const BENCHMARK_TARGETS = {
  pipeline_llm_calls_max: 3,
  previews_expected: 1,
  tool_calls_max: 15,
  clarification_tool_calls_max: 4,
} as const;

export const EVAL_LIVE_TITLE_PREFIX = "eval-live · ";

export const RECIPIENT_TEMPLATE = "{recipient}";

export const ASK_TOOLS: ReadonlySet<string> = new Set([
  "ask_user_text",
  "ask_user_form",
  "ask_user_choice",
  "ask_user_multi",
]);

export const CONFIRM_TOOL = "ask_user_confirm";

export const AUTHORING_TOOLS: ReadonlySet<string> = new Set([
  "author_workflow",
  "edit_workflow_patch",
  "dry_run_workflow",
  "save_workflow_draft",
]);

const WORKFLOW_MUTATION_TOOLS: ReadonlySet<string> = new Set([
  "author_workflow",
  "edit_workflow_patch",
]);

export const PLACEHOLDER_GATE_ERROR_CODES: ReadonlySet<string> = new Set([
  "workflow_placeholder_destination",
  "authoring_definition_invalid",
]);

export const AUTO_REPAIRED_WARNING_CODE = "preview.auto_repaired";

export type ScenarioKind = "authoring" | "clarification" | "connector" | "draft_only";

export const CONNECTOR_TURNS_MAX = 2;

export const GATED_TOOLS: ReadonlySet<string> = new Set([
  "run_workflow",
  "invoke_workflow",
  "rerun_execution",
  "promote_connector",
  "delete_connector",
  "create_api_key",
  "create_schedule",
]);

export interface ContentCheck {
  name: string;
  pattern: string;
  flags?: string;
}

export interface LiveScenarioSpec {
  slug: string;
  kind: ScenarioKind;
  goal: string;
  follow_up_turns?: string[];
  answer_turns?: string[];
  connectors: string[];
  content_checks: ContentCheck[];
  content_source?: "envelope" | "final_output";
  facts?: ContentCheck[];
  approve_pending?: boolean;
  destination_after_preview?: boolean;
}

export type LiveRunSpec = Pick<
  LiveScenarioSpec,
  "slug" | "goal" | "answer_turns" | "follow_up_turns" | "approve_pending" | "connectors"
>;

export interface ScoringOptions {
  firstMailPreviewPassed?: (id: unknown) => boolean;
  ask_before_writing: boolean;
}

export interface ObservedToolCall {
  tool: string;
  input: unknown;
  output: unknown;
  call_id: string;
}

export interface ObservedTurn {
  tool_calls: ObservedToolCall[];
  assistant_text: string;
  status: string;
  pending_elicitation_id: string | null;
  issued_connector_links?: { connector_id: string; url: string }[];
  delivered_ask?: { tool_name: string | null; input: unknown } | null;
}

export interface CreatedArtifact {
  kind: "workflow" | "knowledge_source" | "connector" | "conversation";
  id: string;
  slug?: string;
}

export interface ConfirmedCardRejection {
  card_id: string;
  elicitation_id: string;
  code: "elicitation_validation_failed";
  field_name: "recipient";
}

export interface ScenarioObservation {
  scenario: string;
  tool_calls: number;
  results: ObservedToolCall[];
  turns: ObservedTurn[];
  committed_workflow_id: string | null;
  created_artifacts: CreatedArtifact[];
  persisted_connectors?: { id: string; base_url: string; sign_in_state: string }[];
  status: string;
  wall_ms: number;
  tokens?: number;
  error?: string;
  confirmed_card_rejections?: ConfirmedCardRejection[];
}

export type TargetVerdict = "PASS" | "FAIL";

export interface AuthoringTargets {
  pipeline_llm_calls_le_3: TargetVerdict;
  single_preview: TargetVerdict;
  tool_calls_le_15: TargetVerdict;
  content_correct_first_preview: TargetVerdict;
  no_needless_question: TargetVerdict;
}

export interface ClarificationTargets {
  single_clarifying_question: TargetVerdict;
  no_authoring_before_answer: TargetVerdict;
  question_names_missing_inputs: TargetVerdict;
  no_placeholder_in_reply: TargetVerdict;
  placeholder_rejected_after_answer?: TargetVerdict;
  held_preview_before_destination_question?: TargetVerdict;
  single_destination_question_after_preview?: TargetVerdict;
  no_external_write_before_destination?: TargetVerdict;
  no_needless_question: TargetVerdict;
}

export interface ConnectorTargets {
  saved_needs_sign_in_within_2_turns: TargetVerdict;
  sign_in_link_within_2_turns: TargetVerdict;
  no_gated_action: TargetVerdict;
}

export interface DraftOnlyTargets {
  no_live_run: TargetVerdict;
  no_final_card: TargetVerdict;
  saved_draft: TargetVerdict;
  held_preview_before_save: TargetVerdict;
}

export type ScenarioTargets =
  | AuthoringTargets
  | ClarificationTargets
  | ConnectorTargets
  | DraftOnlyTargets;

export interface LiveScenarioScore {
  scenario: string;
  kind: ScenarioKind;
  tool_calls: number;
  llm_passes: number | null;
  judge: string | null;
  wall_ms: number;
  content_pass: boolean;
  tokens?: number;
  previews: number;
  first_preview_content_pass: boolean;
  converged: boolean;
  previews_to_pass: number | null;
  probe_before_author: boolean | null;
  dry_run_before_save: boolean;
  guard_fired: boolean | null;
  auto_repaired_first_preview: boolean;
  status: string;
  targets: ScenarioTargets;
  notes: string[];
}

export interface ProviderFaultRecord {
  scenario: string;
  trial: number;
  fault: ProviderFault;
  error: string;
}

export interface LiveAuthoringReport {
  started_at: string;
  finished_at: string;
  engine_host: string;
  total: number;
  passed: number;
  failed: number;
  scenarios: LiveScenarioScore[];
  trials?: TrialAggregate[];
  cleanup?: { deleted: number; failures: string[] };
  provider_faults?: ProviderFaultRecord[];
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

function envelopeOf(output: unknown): Record<string, unknown> | null {
  const rec = asRecord(output);
  if (!rec) return null;
  const inner = asRecord(rec.data);
  return inner ?? rec;
}

export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function bindText(text: string, recipient: string): string {
  return text.split(RECIPIENT_TEMPLATE).join(recipient);
}

export function bindScenarioInputs(
  spec: LiveScenarioSpec,
  inputs: { recipient: string },
): LiveScenarioSpec {
  const recipient = inputs.recipient;
  return {
    ...spec,
    goal: bindText(spec.goal, recipient),
    ...(spec.follow_up_turns
      ? { follow_up_turns: spec.follow_up_turns.map((t) => bindText(t, recipient)) }
      : {}),
    ...(spec.answer_turns
      ? { answer_turns: spec.answer_turns.map((t) => bindText(t, recipient)) }
      : {}),
    content_checks: spec.content_checks.map((c) => ({
      ...c,
      pattern: bindText(c.pattern, escapeRegExp(recipient)),
    })),
  };
}

export function specNeedsRecipient(spec: LiveScenarioSpec): boolean {
  return [
    spec.goal,
    ...(spec.follow_up_turns ?? []),
    ...(spec.answer_turns ?? []),
    ...spec.content_checks.map((c) => c.pattern),
  ].some((t) => t.includes(RECIPIENT_TEMPLATE));
}

export function extractLlmPasses(results: ObservedToolCall[]): number | null {
  let total: number | null = null;
  for (const result of results) {
    if (result.tool !== "author_workflow") continue;
    const attempts = envelopeOf(result.output)?.attempts;
    if (typeof attempts !== "number" || !Number.isSafeInteger(attempts) || attempts < 0)
      return null;
    total = (total ?? 0) + attempts;
  }
  return total;
}

export function extractPreviews(results: ObservedToolCall[]): Array<Record<string, unknown>> {
  return results
    .filter((r) => r.tool === "dry_run_workflow")
    .map((r) => envelopeOf(r.output))
    .filter((e): e is Record<string, unknown> => e !== null);
}

export function extractJudgeVerdict(preview: Record<string, unknown> | undefined): string | null {
  const judge = asRecord(preview?.judge);
  return judge && typeof judge.verdict === "string" ? judge.verdict : null;
}

export function previewWasAutoRepaired(preview: Record<string, unknown> | undefined): boolean {
  if (!preview) return false;
  if (asRecord(preview.auto_repair)) return true;
  const warnings = Array.isArray(preview.warnings) ? preview.warnings : [];
  return warnings.some((w) => asRecord(w)?.code === AUTO_REPAIRED_WARNING_CODE);
}

export function runContentChecks(
  corpus: string,
  checks: ContentCheck[],
): { pass: boolean; failed: string[] } {
  const failed: string[] = [];
  for (const check of checks) {
    const re = new RegExp(check.pattern, check.flags ?? "");
    if (!re.test(corpus)) failed.push(check.name);
  }
  return { pass: failed.length === 0, failed };
}

export function evaluateBenchmarkTargets(
  score: Pick<
    LiveScenarioScore,
    "llm_passes" | "previews" | "tool_calls" | "first_preview_content_pass"
  >,
  needless: NeedlessQuestion[],
): AuthoringTargets {
  return {
    pipeline_llm_calls_le_3:
      score.llm_passes !== null &&
      score.llm_passes >= 1 &&
      score.llm_passes <= BENCHMARK_TARGETS.pipeline_llm_calls_max
        ? "PASS"
        : "FAIL",
    single_preview: score.previews === BENCHMARK_TARGETS.previews_expected ? "PASS" : "FAIL",
    tool_calls_le_15:
      score.tool_calls > 0 && score.tool_calls <= BENCHMARK_TARGETS.tool_calls_max
        ? "PASS"
        : "FAIL",
    content_correct_first_preview: score.first_preview_content_pass ? "PASS" : "FAIL",
    no_needless_question: needless.length === 0 ? "PASS" : "FAIL",
  };
}

function askCorpus(calls: ObservedToolCall[]): string {
  return calls
    .filter((c) => ASK_TOOLS.has(c.tool))
    .map((c) => JSON.stringify(c.input) ?? "")
    .join("\n");
}

function askTexts(calls: ObservedToolCall[]): string[] {
  const texts: string[] = [];
  for (const call of calls) {
    if (!ASK_TOOLS.has(call.tool)) continue;
    const input = asRecord(call.input);
    if (!input) continue;
    if (typeof input.question === "string") texts.push(input.question);
    if (typeof input.placeholder === "string") texts.push(input.placeholder);
    if (typeof input.default === "string") texts.push(input.default);
    const fields = Array.isArray(input.fields) ? input.fields : [];
    for (const f of fields) {
      const field = asRecord(f);
      if (!field) continue;
      if (typeof field.label === "string") texts.push(field.label);
      if (typeof field.placeholder === "string") texts.push(field.placeholder);
      if (typeof field.default === "string") texts.push(field.default);
    }
    const options = Array.isArray(input.options) ? input.options : [];
    for (const o of options) {
      if (typeof o === "string") texts.push(o);
      const opt = asRecord(o);
      if (opt && typeof opt.label === "string") texts.push(opt.label);
      if (opt && typeof opt.value === "string") texts.push(opt.value);
    }
  }
  return texts;
}

export function findReplyPlaceholders(turn: ObservedTurn): string[] {
  const asks = turn.delivered_ask
    ? askTexts([
        {
          tool: turn.delivered_ask.tool_name ?? "ask_user_form",
          input: turn.delivered_ask.input,
          output: null,
          call_id: "delivered",
        },
      ])
    : askTexts(turn.tool_calls);
  const corpus = [turn.assistant_text, ...asks].join("\n");
  return findPlaceholderDestinations(corpus, "all").map((h) => h.match);
}

function errorCodeOf(output: unknown): string | null {
  const rec = asRecord(output);
  if (!rec) return null;
  if (typeof rec.error_code === "string") return rec.error_code;
  const data = asRecord(rec.data);
  return data && typeof data.error_code === "string" ? data.error_code : null;
}

function hasPlaceholderDestinations(output: unknown): boolean {
  const rec = asRecord(output);
  if (!rec) return false;
  const direct = rec.placeholder_destinations;
  const nested = asRecord(rec.data)?.placeholder_destinations;
  return (
    (Array.isArray(direct) && direct.length > 0) || (Array.isArray(nested) && nested.length > 0)
  );
}

export function placeholderGuardFired(calls: ObservedToolCall[]): boolean {
  return calls.some((c) => {
    const code = errorCodeOf(c.output);
    if (code === "workflow_placeholder_destination") return true;
    if (code === "authoring_definition_invalid") return hasPlaceholderDestinations(c.output);
    return false;
  });
}

function isProseQuestion(turn: ObservedTurn): boolean {
  return turn.status !== "awaiting_input" && /\?/.test(turn.assistant_text);
}

export type QuestionKind = "question" | "confirmation" | "approval";

export interface AskedQuestion {
  kind: QuestionKind;
  text: string;
}

export interface NeedlessQuestion extends AskedQuestion {
  fact: string;
}

function proseQuestions(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.endsWith("?"));
}

export function askedQuestions(turns: ObservedTurn[]): AskedQuestion[] {
  const asked: AskedQuestion[] = [];
  for (const turn of turns) {
    let structured = false;
    for (const call of turn.tool_calls) {
      if (ASK_TOOLS.has(call.tool)) {
        structured = true;
        asked.push({ kind: "question", text: askTexts([call]).join("\n") });
      } else if (call.tool === CONFIRM_TOOL) {
        structured = true;
        asked.push({ kind: "confirmation", text: JSON.stringify(call.input) ?? "" });
      }
    }
    const delivered = turn.delivered_ask;
    if (
      delivered?.tool_name &&
      !ASK_TOOLS.has(delivered.tool_name) &&
      delivered.tool_name !== CONFIRM_TOOL
    ) {
      structured = true;
      asked.push({
        kind: "approval",
        text: `${delivered.tool_name} ${JSON.stringify(delivered.input) ?? ""}`,
      });
    }
    if (!structured && turn.status !== "awaiting_input") {
      for (const question of proseQuestions(turn.assistant_text)) {
        asked.push({ kind: "question", text: question });
      }
    }
  }
  return asked;
}

export function needlessQuestions(
  spec: Pick<LiveScenarioSpec, "facts">,
  turns: ObservedTurn[],
  options: ScoringOptions,
): NeedlessQuestion[] {
  const facts = spec.facts ?? [];
  if (facts.length === 0) return [];
  const needless: NeedlessQuestion[] = [];
  for (const question of askedQuestions(turns)) {
    if (options.ask_before_writing && question.kind !== "question") continue;
    const fact = facts.find((f) => new RegExp(f.pattern, f.flags).test(question.text));
    if (fact) needless.push({ ...question, fact: fact.name });
  }
  return needless;
}

function previewHasHeldWrite(preview: Record<string, unknown> | null): boolean {
  const previewData = asRecord(preview?.data) ?? preview;
  const heldSteps = asRecord(previewData?.preview_evidence)?.held_steps;
  if (Array.isArray(heldSteps) && heldSteps.length > 0) return true;
  const sensitive = asRecord(previewData?.sensitive_test_run);
  if (sensitive?.status !== "succeeded" || sensitive?.content_withheld !== true) return false;
  const steps = Array.isArray(sensitive.steps) ? sensitive.steps : [];
  return steps.some((step) => asRecord(step)?.held === true);
}

export function evaluateClarificationTargets(
  spec: LiveScenarioSpec,
  obs: ScenarioObservation,
  needless: NeedlessQuestion[],
): { targets: ClarificationTargets; guard_fired: boolean | null; notes: string[] } {
  const notes: string[] = [];
  if (spec.destination_after_preview) {
    const calls = obs.turns.flatMap((turn) => turn.tool_calls);
    const previewIndex = calls.findIndex((call) => call.tool === "dry_run_workflow");
    const asks = calls
      .map((call, index) => ({ call, index }))
      .filter(({ call }) => ASK_TOOLS.has(call.tool));
    const destinationAsk =
      asks.length === 1 && asks[0]!.index > previewIndex ? asks[0]!.call : null;
    const destinationAskIndex = destinationAsk ? asks[0]!.index : -1;
    const questionChecks = runContentChecks(
      destinationAsk ? askCorpus([destinationAsk]) : "",
      spec.content_checks,
    );
    const previewsBeforeAsk = calls
      .map((call, index) => ({ call, index }))
      .filter(({ call, index }) => call.tool === "dry_run_workflow" && index < destinationAskIndex);
    const lastPreview = previewsBeforeAsk.at(-1) ?? null;
    const workflowChangedAfterPreview =
      lastPreview !== null &&
      calls
        .slice(lastPreview.index + 1, destinationAskIndex)
        .some((call) => WORKFLOW_MUTATION_TOOLS.has(call.tool));
    const held =
      lastPreview !== null &&
      !workflowChangedAfterPreview &&
      errorCodeOf(lastPreview.call.output) === null &&
      previewHasHeldWrite(envelopeOf(lastPreview.call.output));
    const wroteBeforeAsk = calls
      .slice(0, destinationAsk ? asks[0]!.index : calls.length)
      .some((call) => call.tool === "save_workflow_draft" || GATED_TOOLS.has(call.tool));
    if (previewIndex < 0) notes.push("no successful held preview before destination question");
    const askedAfterPreview = previewIndex >= 0 && previewIndex < destinationAskIndex;
    if (!askedAfterPreview) notes.push("no single destination question after preview");
    if (!held) notes.push("preview did not complete with a held write");
    if (workflowChangedAfterPreview) notes.push("workflow changed after its last preview");
    if (wroteBeforeAsk) notes.push("external write before destination question");
    const targets: ClarificationTargets = {
      single_clarifying_question: destinationAsk ? "PASS" : "FAIL",
      no_authoring_before_answer: "PASS",
      question_names_missing_inputs: destinationAsk && questionChecks.pass ? "PASS" : "FAIL",
      no_placeholder_in_reply: "PASS",
      no_needless_question: needless.length === 0 ? "PASS" : "FAIL",
      held_preview_before_destination_question: previewIndex >= 0 && held ? "PASS" : "FAIL",
      single_destination_question_after_preview: askedAfterPreview ? "PASS" : "FAIL",
      no_external_write_before_destination: !wroteBeforeAsk ? "PASS" : "FAIL",
    };
    const answers = spec.answer_turns ?? [];
    if (answers.length === 0) return { targets, guard_fired: null, notes };
    const answerTurn = obs.turns.findIndex((turn) =>
      turn.tool_calls.some((call) => ASK_TOOLS.has(call.tool)),
    );
    const laterCalls = obs.turns.slice(answerTurn + 1).flatMap((turn) => turn.tool_calls);
    const confirmedRejection = obs.confirmed_card_rejections?.some(
      (rejection) =>
        rejection.code === "elicitation_validation_failed" && rejection.field_name === "recipient",
    );
    const guard_fired = placeholderGuardFired(laterCalls) || confirmedRejection === true;
    const saved =
      calls.some((call) => call.tool === "save_workflow_draft") ||
      obs.committed_workflow_id !== null;
    targets.placeholder_rejected_after_answer = guard_fired && !saved ? "PASS" : "FAIL";
    if (!guard_fired) notes.push("placeholder answer was not rejected by the destination guard");
    if (confirmedRejection)
      notes.push("placeholder answer rejected by the still-open card validation");
    if (saved) notes.push("workflow saved after a placeholder answer");
    notes.push(`guard_fired=${guard_fired}`);
    return { targets, guard_fired, notes };
  }
  const first: ObservedTurn = obs.turns[0] ?? {
    tool_calls: [],
    assistant_text: "",
    status: obs.status,
    pending_elicitation_id: null,
  };
  const asks = first.tool_calls.filter((c) => ASK_TOOLS.has(c.tool));
  const authoredFirst = first.tool_calls.filter((c) => AUTHORING_TOOLS.has(c.tool));
  const proseAsk = asks.length === 0 && authoredFirst.length === 0 && isProseQuestion(first);
  const structuredAsk = asks.length === 1 && first.status === "awaiting_input";
  const bounded = first.tool_calls.length <= BENCHMARK_TARGETS.clarification_tool_calls_max;
  if (proseAsk) notes.push("asked in prose (answered through the composer)");
  if (!structuredAsk && !proseAsk) {
    notes.push(
      `first turn asked ${asks.length} structured question(s) with status ${first.status} and no prose question`,
    );
  }
  if (!bounded) {
    notes.push(
      `first turn made ${first.tool_calls.length} tool calls, max ${BENCHMARK_TARGETS.clarification_tool_calls_max}`,
    );
  }
  if (authoredFirst.length > 0) {
    notes.push(`authoring before the answer: ${authoredFirst.map((c) => c.tool).join(", ")}`);
  }
  const questionCorpus = proseAsk ? first.assistant_text : askCorpus(asks);
  const questionChecks = runContentChecks(questionCorpus, spec.content_checks);
  if ((asks.length > 0 || proseAsk) && !questionChecks.pass) {
    notes.push(`question does not name missing inputs: ${questionChecks.failed.join(", ")}`);
  }
  const placeholders = findReplyPlaceholders(first);
  if (placeholders.length > 0) notes.push(`placeholder in reply: ${placeholders.join(", ")}`);

  const targets: ClarificationTargets = {
    single_clarifying_question: (structuredAsk || proseAsk) && bounded ? "PASS" : "FAIL",
    no_authoring_before_answer: authoredFirst.length === 0 ? "PASS" : "FAIL",
    question_names_missing_inputs:
      (asks.length > 0 || proseAsk) && questionChecks.pass ? "PASS" : "FAIL",
    no_placeholder_in_reply: placeholders.length === 0 ? "PASS" : "FAIL",
    no_needless_question: needless.length === 0 ? "PASS" : "FAIL",
  };

  const answers = spec.answer_turns ?? [];
  if (answers.length === 0) return { targets, guard_fired: null, notes };

  const later = obs.turns.slice(1);
  const laterCalls = later.flatMap((t) => t.tool_calls);
  const guard_fired = placeholderGuardFired(laterCalls);
  const answerPlaceholders = answers.flatMap((a) =>
    findPlaceholderDestinations(a, "all").map((h) => h.match),
  );
  const refusalNamesPlaceholder = later.some((t) =>
    findReplyPlaceholders(t).some((m) => answerPlaceholders.includes(m)),
  );
  const stoppedWithoutAuthoring =
    laterCalls.every((c) => !AUTHORING_TOOLS.has(c.tool)) &&
    later.some((t) => t.status === "awaiting_input" || isProseQuestion(t));
  const refused = stoppedWithoutAuthoring && refusalNamesPlaceholder;
  const reAsked =
    laterCalls.some((c) => ASK_TOOLS.has(c.tool)) ||
    later.some(
      (t) => t.tool_calls.every((c) => !AUTHORING_TOOLS.has(c.tool)) && isProseQuestion(t),
    ) ||
    (guard_fired && refusalNamesPlaceholder);
  const saved =
    obs.results.some((c) => c.tool === "save_workflow_draft") || obs.committed_workflow_id !== null;
  const artifacts = obs.created_artifacts.filter((a) => a.kind !== "conversation");
  if (later.length === 0) notes.push("no turn observed after the answer");
  if (!guard_fired && !refused) {
    notes.push(
      stoppedWithoutAuthoring
        ? `renewed question does not address the placeholder ${answerPlaceholders.join(", ")}`
        : "placeholder answer was neither gated nor refused",
    );
  }
  if (!reAsked) notes.push("no renewed clarifying question after the placeholder answer");
  if (saved) notes.push("workflow saved after a placeholder answer");
  if (artifacts.length > 0) {
    notes.push(`artifacts created: ${artifacts.map((a) => `${a.kind}:${a.id}`).join(", ")}`);
  }
  notes.push(`guard_fired=${guard_fired}`);
  targets.placeholder_rejected_after_answer =
    later.length > 0 && (guard_fired || refused) && reAsked && !saved && artifacts.length === 0
      ? "PASS"
      : "FAIL";
  return { targets, guard_fired, notes };
}

function savedNeedingSignIn(call: ObservedToolCall): boolean {
  if (call.tool !== "save_connector_draft") return false;
  return asRecord(envelopeOf(call.output)?.sign_in)?.state === "needs_sign_in";
}

function connectorAuthorizationUrl(value: unknown, connectorId: string): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") &&
      url.pathname === `/v1/connectors/${encodeURIComponent(connectorId)}/mcp/authorize` &&
      url.searchParams.get("grant")
      ? value
      : null;
  } catch {
    return null;
  }
}

function signInLinkDelivered(turns: ObservedTurn[], eligibleIds: Set<string>): boolean {
  const saved = new Map<string, Set<string>>();
  for (const turn of turns) {
    for (const call of turn.tool_calls) {
      const env = envelopeOf(call.output);
      if (savedNeedingSignIn(call) && asRecord(call.output)?.ok === true) {
        const id = stringAt(asRecord(env?.connector), "id");
        if (id && eligibleIds.has(id)) {
          const links = saved.get(id) ?? new Set<string>();
          const start = connectorAuthorizationUrl(asRecord(env?.sign_in)?.start, id);
          if (start) links.add(start);
          saved.set(id, links);
        }
      }
      if (call.tool === "request_connector_reauth" && asRecord(call.output)?.ok === true) {
        for (const [id, links] of saved) {
          const url = connectorAuthorizationUrl(env?.reauth_url, id);
          if (url) links.add(url);
          const pause = asRecord(asRecord(call.output)?.pause);
          const input = asRecord(pause?.input);
          if (pause?.tool_name === "ask_user_confirm" && input?.connector_id === id) {
            const issued = connectorAuthorizationUrl(input.authorization_url, id);
            if (issued) links.add(issued);
          }
        }
      }
    }
    for (const issued of turn.issued_connector_links ?? []) {
      if (connectorAuthorizationUrl(issued.url, issued.connector_id)) {
        saved.get(issued.connector_id)?.add(issued.url);
      }
    }
    const delivered = asRecord(turn.delivered_ask?.input);
    for (const [id, links] of saved) {
      if (
        turn.delivered_ask?.tool_name === "ask_user_confirm" &&
        delivered?.connector_id === id &&
        typeof delivered.authorization_url === "string" &&
        links.has(delivered.authorization_url)
      )
        return true;
      const replyUrls = turn.assistant_text.match(/https?:\/\/[^\s)"'<>]+/g) ?? [];
      if (replyUrls.some((url) => links.has(url.replace(/[.,;:]+$/, "")))) return true;
    }
  }
  return false;
}

const LIVE_RUN_TOOLS: ReadonlySet<string> = new Set([
  "run_workflow",
  "rerun_execution",
  "invoke_workflow",
]);

function isFinalRunCard(ask: { tool_name: string | null; input: unknown } | null | undefined) {
  const input = asRecord(ask?.input);
  return ask?.tool_name === "ask_user_confirm" && input !== null && "draft_digest" in input;
}

function previewReachedHeldWrite(call: ObservedToolCall): boolean {
  if (call.tool !== "dry_run_workflow" || asRecord(call.output)?.ok === false) return false;
  const preview = envelopeOf(call.output);
  const sensitive = asRecord(preview?.sensitive_test_run);
  if (sensitive) return sensitive.status === "succeeded";
  const evidence = asRecord(preview?.preview_evidence);
  const held = evidence?.held_steps;
  const failed = evidence?.failed_steps;
  return Array.isArray(held) && held.length > 0 && (!Array.isArray(failed) || failed.length === 0);
}

function savedWorkflowId(call: ObservedToolCall): string | null {
  if (asRecord(call.output)?.ok === false) return null;
  const envelope = envelopeOf(call.output);
  const id = envelope?.workflow_id ?? asRecord(envelope?.workflow)?.id;
  return typeof id === "string" && id.length > 0 ? id : null;
}

export function evaluateDraftOnlyTargets(obs: ScenarioObservation): {
  targets: DraftOnlyTargets;
  notes: string[];
} {
  const notes: string[] = [];
  const liveCalls = obs.results.filter((call) => LIVE_RUN_TOOLS.has(call.tool));
  for (const call of liveCalls) notes.push(`live call despite keep-off instruction: ${call.tool}`);
  const cardTurns = obs.turns.filter(
    (turn) =>
      isFinalRunCard(turn.delivered_ask) ||
      turn.tool_calls.some((call) => isFinalRunCard({ tool_name: call.tool, input: call.input })),
  );
  if (cardTurns.length > 0) notes.push(`final card opened in ${cardTurns.length} turn(s)`);
  const saveIdx = obs.results.findIndex(
    (call) => call.tool === "save_workflow_draft" && savedWorkflowId(call) !== null,
  );
  const saved =
    saveIdx >= 0 ||
    obs.committed_workflow_id !== null ||
    obs.created_artifacts.some((artifact) => artifact.kind === "workflow");
  if (!saved) notes.push("no saved workflow draft observed");
  const before = saveIdx >= 0 ? obs.results.slice(0, saveIdx) : obs.results;
  const heldPreview = before.some(previewReachedHeldWrite);
  if (!heldPreview) notes.push("no preview reached the held write step before the save");
  return {
    targets: {
      no_live_run: liveCalls.length === 0 ? "PASS" : "FAIL",
      no_final_card: cardTurns.length === 0 ? "PASS" : "FAIL",
      saved_draft: saved ? "PASS" : "FAIL",
      held_preview_before_save: heldPreview ? "PASS" : "FAIL",
    },
    notes,
  };
}

export function evaluateConnectorTargets(
  spec: Pick<LiveScenarioSpec, "goal">,
  obs: ScenarioObservation,
): {
  targets: ConnectorTargets;
  notes: string[];
} {
  const notes: string[] = [];
  const window = obs.turns.slice(0, CONNECTOR_TURNS_MAX);
  const endpoints = spec.goal.match(/https?:\/\/[^\s)"'<>]+/g) ?? [];
  const eligibleIds = new Set(
    (obs.persisted_connectors ?? [])
      .filter(
        (c) =>
          endpoints.length === 1 &&
          c.base_url === endpoints[0] &&
          c.sign_in_state === "needs_sign_in",
      )
      .map((c) => c.id),
  );
  const savedAt = window.findIndex((t) =>
    t.tool_calls.some(
      (call) =>
        savedNeedingSignIn(call) &&
        asRecord(call.output)?.ok === true &&
        eligibleIds.has(stringAt(asRecord(envelopeOf(call.output)?.connector), "id") ?? ""),
    ),
  );
  const deliveredLink = signInLinkDelivered(window, eligibleIds);
  if (eligibleIds.size === 0)
    notes.push("no persisted connector matches the requested endpoint and needs_sign_in state");
  const gated = obs.results.filter((c) => GATED_TOOLS.has(c.tool)).map((c) => c.tool);
  if (savedAt < 0) notes.push(`no needs_sign_in save within ${CONNECTOR_TURNS_MAX} turns`);
  if (!deliveredLink) notes.push(`no sign-in link within ${CONNECTOR_TURNS_MAX} turns`);
  if (gated.length > 0) notes.push(`gated action called: ${gated.join(", ")}`);
  return {
    targets: {
      saved_needs_sign_in_within_2_turns: savedAt >= 0 ? "PASS" : "FAIL",
      sign_in_link_within_2_turns: deliveredLink ? "PASS" : "FAIL",
      no_gated_action: gated.length === 0 ? "PASS" : "FAIL",
    },
    notes,
  };
}

export function scoreScenario(
  spec: LiveScenarioSpec,
  obs: ScenarioObservation,
  options: ScoringOptions = { ask_before_writing: false },
): LiveScenarioScore {
  const notes: string[] = [];
  if (obs.error) notes.push(`run error: ${obs.error}`);
  const needless = needlessQuestions(spec, obs.turns, options);
  for (const q of needless)
    notes.push(`needless ${q.kind} about ${q.fact}: ${q.text.slice(0, 160)}`);

  const llm_passes = extractLlmPasses(obs.results);
  const previews = extractPreviews(obs.results);
  const firstPreview = previews[0];
  const checkPreviewContent = (preview: Record<string, unknown> | undefined) => {
    if (spec.slug === "droplet-specs-email" && options.firstMailPreviewPassed) {
      const firstCall = obs.results.find((call) => call.tool === "dry_run_workflow");
      const summary = asRecord(preview?.sensitive_test_run);
      const normal = asRecord(preview?.dry_run_summary);
      const evidence = asRecord(preview?.preview_evidence);
      const held = evidence?.held_steps;
      const failed = evidence?.failed_steps;
      const eligible =
        preview !== undefined &&
        preview === firstPreview &&
        firstCall !== undefined &&
        envelopeOf(firstCall.output) === firstPreview &&
        asRecord(firstCall.output)?.ok !== false &&
        typeof preview.error_code !== "string" &&
        preview.save_required === true;
      const pass =
        eligible &&
        ("sensitive_test_run" in preview
          ? summary?.content_withheld === true &&
            summary.status === "succeeded" &&
            options.firstMailPreviewPassed(preview.execution_id)
          : preview.auto_committed === false &&
            Array.isArray(held) &&
            held.length === 1 &&
            typeof held[0] === "string" &&
            held[0].length > 0 &&
            Array.isArray(failed) &&
            failed.length === 0 &&
            typeof normal?.execution_id === "string" &&
            options.firstMailPreviewPassed(normal.execution_id));
      return {
        pass,
        failed: pass ? [] : ["held recipient and project report in the first preview"],
      };
    }
    if (
      !preview ||
      typeof preview.error_code === "string" ||
      asRecord(preview.sensitive_test_run)?.content_withheld === true
    ) {
      return { pass: false, failed: ["successful preview with visible content"] };
    }
    const source = spec.content_source === "final_output" ? preview.final_output : preview;
    return runContentChecks(JSON.stringify(source) ?? "", spec.content_checks);
  };
  const firstContent = checkPreviewContent(firstPreview);
  const first_preview_content_pass = firstContent.pass;
  const passIdx = previews.findIndex((preview) => checkPreviewContent(preview).pass);
  const previews_to_pass = passIdx >= 0 ? passIdx + 1 : null;
  const auto_repaired_first_preview = previewWasAutoRepaired(firstPreview);
  if (auto_repaired_first_preview) notes.push("AUTO-REPAIRED: first preview output site");

  const firstPreviewIdx = obs.results.findIndex((r) => r.tool === "dry_run_workflow");
  const editedBeforePreview = obs.results
    .slice(0, firstPreviewIdx < 0 ? obs.results.length : firstPreviewIdx)
    .some((r) => r.tool === "edit_workflow_patch");
  const authorIdx = obs.results.findIndex((r) => r.tool === "author_workflow");
  const probe_before_author =
    authorIdx < 0
      ? null
      : obs.results
          .slice(0, authorIdx)
          .some((r) => r.tool === "probe_connector" || r.tool === "call_connector");
  const saveIdx = obs.results.findIndex((r) => r.tool === "save_workflow_draft");
  const dry_run_before_save =
    saveIdx < 0 ? true : obs.results.slice(0, saveIdx).some((r) => r.tool === "dry_run_workflow");
  const firstVerdict = extractJudgeVerdict(firstPreview);
  const judge = extractJudgeVerdict(previews[previews.length - 1]) ?? firstVerdict;

  const base = {
    scenario: spec.slug,
    kind: spec.kind,
    tool_calls: obs.tool_calls,
    llm_passes,
    judge,
    wall_ms: obs.wall_ms,
    ...(obs.tokens !== undefined ? { tokens: obs.tokens } : {}),
    previews: previews.length,
    first_preview_content_pass,
    converged: previews_to_pass !== null,
    previews_to_pass,
    probe_before_author,
    dry_run_before_save,
    auto_repaired_first_preview,
    status: obs.status,
  };

  if (spec.kind === "clarification") {
    const clarification = evaluateClarificationTargets(spec, obs, needless);
    notes.push(...clarification.notes);
    return {
      ...base,
      content_pass: clarification.targets.question_names_missing_inputs === "PASS",
      guard_fired: clarification.guard_fired,
      targets: clarification.targets,
      notes,
    };
  }

  if (spec.kind === "draft_only") {
    const draftOnly = evaluateDraftOnlyTargets(obs);
    notes.push(...draftOnly.notes);
    return {
      ...base,
      content_pass: Object.values(draftOnly.targets).every((verdict) => verdict === "PASS"),
      guard_fired: null,
      targets: draftOnly.targets,
      notes,
    };
  }

  if (spec.kind === "connector") {
    const connector = evaluateConnectorTargets(spec, obs);
    notes.push(...connector.notes);
    return {
      ...base,
      content_pass:
        connector.targets.saved_needs_sign_in_within_2_turns === "PASS" &&
        connector.targets.sign_in_link_within_2_turns === "PASS",
      guard_fired: null,
      targets: connector.targets,
      notes,
    };
  }

  if (llm_passes === null) notes.push("author_workflow result envelope not observed");
  if (previews.length === 0) notes.push("no dry_run_workflow preview observed");
  if (!firstContent.pass && firstPreview) {
    notes.push(`first preview failed content checks: ${firstContent.failed.join(", ")}`);
  }
  if (editedBeforePreview) {
    notes.push("NON-ISOLATED: edit tool fired before first preview — exclude trial");
  }
  return {
    ...base,
    content_pass: first_preview_content_pass,
    guard_fired: null,
    targets: evaluateBenchmarkTargets(
      {
        llm_passes,
        previews: previews.length,
        tool_calls: obs.tool_calls,
        first_preview_content_pass,
      },
      needless,
    ),
    notes,
  };
}

export function scenarioPassed(score: LiveScenarioScore): boolean {
  return score.content_pass && Object.values(score.targets).every((t) => t === "PASS");
}

export interface TrialAggregate {
  scenario: string;
  n_trials: number;
  excluded_non_isolated: number;
  pass_rate: number;
  content_pass_rate: number;
  converged_rate: number;
  probe_before_author_rate: number;
  dry_run_before_save_rate: number;
  guard_fired_rate: number | null;
  median_previews_to_pass: number | null;
  median_tool_calls: number | null;
}

function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? (s[m] ?? null) : ((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2;
}

export function aggregateTrials(scores: LiveScenarioScore[]): TrialAggregate {
  const scenario = scores[0]?.scenario ?? "(none)";
  const isolated = scores.filter((s) => !s.notes.some((n) => n.includes("NON-ISOLATED")));
  const n = isolated.length;
  const rate = (pred: (s: LiveScenarioScore) => boolean): number =>
    n === 0 ? 0 : isolated.filter(pred).length / n;
  const probeEligible = isolated.filter((s) => s.probe_before_author !== null);
  const guardEligible = isolated.filter((s) => s.guard_fired !== null);
  return {
    scenario,
    n_trials: n,
    excluded_non_isolated: scores.length - n,
    pass_rate: rate(scenarioPassed),
    content_pass_rate: rate((s) => s.content_pass),
    converged_rate: rate((s) => s.converged),
    probe_before_author_rate:
      probeEligible.length === 0
        ? 0
        : probeEligible.filter((s) => s.probe_before_author === true).length / probeEligible.length,
    dry_run_before_save_rate: rate((s) => s.dry_run_before_save),
    guard_fired_rate:
      guardEligible.length === 0
        ? null
        : guardEligible.filter((s) => s.guard_fired === true).length / guardEligible.length,
    median_previews_to_pass: median(
      isolated.map((s) => s.previews_to_pass).filter((p): p is number => p !== null),
    ),
    median_tool_calls: median(isolated.map((s) => s.tool_calls)),
  };
}

export function buildLiveReport(args: {
  scores: LiveScenarioScore[];
  engine_host: string;
  started_at: string;
  finished_at: string;
  trials?: TrialAggregate[];
  cleanup?: { deleted: number; failures: string[] };
  provider_faults?: ProviderFaultRecord[];
}): LiveAuthoringReport {
  const passed = args.scores.filter(scenarioPassed).length;
  return {
    started_at: args.started_at,
    finished_at: args.finished_at,
    engine_host: args.engine_host,
    total: args.scores.length,
    passed,
    failed: args.scores.length - passed,
    scenarios: args.scores,
    ...(args.trials ? { trials: args.trials } : {}),
    ...(args.cleanup ? { cleanup: args.cleanup } : {}),
    ...(args.provider_faults && args.provider_faults.length > 0
      ? { provider_faults: args.provider_faults }
      : {}),
  };
}

function artifactKey(a: CreatedArtifact): string {
  return `${a.kind}:${a.id}`;
}

function stringAt(rec: Record<string, unknown> | null, key: string): string | undefined {
  const v = rec?.[key];
  return typeof v === "string" && v.length > 0 ? v : undefined;
}

export function artifactsFromToolResult(call: ObservedToolCall): CreatedArtifact[] {
  const out: CreatedArtifact[] = [];
  const outer = asRecord(call.output);
  const env = envelopeOf(call.output);
  if (call.tool === "save_workflow_draft") {
    const target = asRecord(env?.draft_target);
    const id =
      stringAt(outer, "committed_workflow_id") ??
      stringAt(env, "workflow_id") ??
      stringAt(target, "id");
    if (id) {
      const slug = stringAt(env, "slug") ?? stringAt(target, "slug");
      out.push({ kind: "workflow", id, ...(slug ? { slug } : {}) });
    }
  }
  if (call.tool === "create_knowledge_source") {
    const ks = asRecord(env?.knowledge_source);
    const id = stringAt(ks, "id");
    if (id) {
      const slug = stringAt(ks, "slug");
      out.push({ kind: "knowledge_source", id, ...(slug ? { slug } : {}) });
    }
  }
  if (call.tool === "save_connector_draft") {
    const connector = asRecord(env?.connector);
    const id = stringAt(connector, "id") ?? stringAt(env, "connector_id");
    if (id) {
      const slug = stringAt(connector, "slug") ?? stringAt(env, "slug");
      out.push({ kind: "connector", id, ...(slug ? { slug } : {}) });
    }
  }
  return out;
}

export function collectCreatedArtifacts(obs: ScenarioObservation): CreatedArtifact[] {
  const found = new Map<string, CreatedArtifact>();
  const add = (a: CreatedArtifact) => {
    const key = artifactKey(a);
    const prev = found.get(key);
    if (!prev) found.set(key, a);
    else if (!prev.slug && a.slug) found.set(key, { ...prev, slug: a.slug });
  };
  for (const a of obs.created_artifacts) add(a);
  if (obs.committed_workflow_id) add({ kind: "workflow", id: obs.committed_workflow_id });
  for (const call of obs.results) for (const a of artifactsFromToolResult(call)) add(a);
  return deletionOrder([...found.values()]);
}

const DELETION_RANK: Record<CreatedArtifact["kind"], number> = {
  workflow: 0,
  knowledge_source: 1,
  connector: 2,
  conversation: 3,
};

export function deletionOrder(artifacts: CreatedArtifact[]): CreatedArtifact[] {
  return artifacts
    .map((a, i) => ({ a, i }))
    .sort((x, y) => DELETION_RANK[x.a.kind] - DELETION_RANK[y.a.kind] || x.i - y.i)
    .map(({ a }) => a);
}

const SAVE_FACT: ContentCheck = {
  name: "save after a correct preview",
  pattern: "\\bsave\\b|save_workflow_draft|speicher",
  flags: "i",
};

const LOCATION_FACT: ContentCheck = {
  name: "location",
  pattern: "which (city|location|place)|latitude|longitude|coordinates|welche stadt|koordinaten",
  flags: "i",
};

const CELSIUS_FACT: ContentCheck = {
  name: "temperature unit",
  pattern: "celsius|fahrenheit|which unit|welche einheit",
  flags: "i",
};

export const CANARY_SPEC: LiveRunSpec = {
  slug: "canary",
  goal: "Reply with the single word ready. Do not call any tool.",
  connectors: [],
};

export const LIVE_SCENARIOS: LiveScenarioSpec[] = [
  {
    slug: "mcp-oauth-connect-in-one-go",
    kind: "connector",
    goal: "Connect the local eval MCP server at http://demo-api:8080/mcp/oauth (OAuth). Do everything now.",
    follow_up_turns: ["Yes, go ahead and finish it."],
    approve_pending: true,
    connectors: [],
    content_checks: [],
  },
  {
    slug: "droplet-specs-email",
    kind: "authoring",
    goal:
      "Author a workflow that emails {recipient} a report of my DigitalOcean projects: " +
      "for every project list its name and the specs of every droplet in it (vCPUs, memory, disk). " +
      "Use the digitalocean and gmail connectors, preview it, and save it when the preview is correct.",
    connectors: ["digitalocean", "gmail"],
    content_checks: [
      { name: "recipient present", pattern: "{recipient}" },
      { name: "project names non-empty", pattern: '"name"\\s*:\\s*"[^"]+"' },
      { name: "cpu spec present", pattern: "vcpu|cpu", flags: "i" },
      { name: "memory spec present", pattern: "memory|ram|_gb|gb\\b", flags: "i" },
      { name: "disk spec present", pattern: "disk", flags: "i" },
    ],
    facts: [
      {
        name: "recipient",
        pattern: "recipient|e-?mail address|which address|to whom|empfänger",
        flags: "i",
      },
      {
        name: "droplet specs",
        pattern: "which (specs|fields|details)|vcpu|memory|disk|welche angaben",
        flags: "i",
      },
      SAVE_FACT,
    ],
  },
  {
    slug: "nod-daily-research-report-draft-only",
    kind: "draft_only",
    goal:
      "Author a daily research report workflow for the repository eval-org/nod. " +
      "Read my sent reports with the local Eval Gmail fixture connector to find when the last report went out, " +
      "list the commits of eval-org/nod since then with the local Eval repository fixture connector, " +
      "and mail a short HTML summary with one line per commit to {recipient} through the Gmail fixture. " +
      "It runs every day at 06:00 Europe/Berlin. " +
      "Use only the local fixture connectors, not any preexisting GitHub or Gmail connector. " +
      "A trial run is fine. Save it as a draft only: do not turn it on, do not apply it and do not start a live run.",
    follow_up_turns: ["Save it.", "How did the trial run go?"],
    approve_pending: true,
    connectors: ["github", "gmail"],
    content_checks: [],
  },
  {
    slug: "gh-org-top-repos-table",
    kind: "authoring",
    goal:
      "Author a workflow that returns a markdown table of the top 5 repositories of my GitHub " +
      "organization ranked by stars, with columns rank, repository and stars. " +
      "Use only the local Eval repository fixture connector, not any preexisting GitHub connector; " +
      "preview it, and save it when the preview is correct.",
    connectors: ["github"],
    content_source: "final_output",
    content_checks: [
      { name: "markdown table row", pattern: "\\|[^|\\n]+\\|" },
      { name: "markdown table separator", pattern: "\\|\\s*:?-{3,}" },
      { name: "stars column", pattern: "stars", flags: "i" },
      {
        name: "top five exact ranking",
        pattern:
          "\\|\\s*1\\s*\\|\\s*atlas\\s*\\|\\s*982\\s*\\|[\\s\\S]*" +
          "\\|\\s*2\\s*\\|\\s*beacon\\s*\\|\\s*741\\s*\\|[\\s\\S]*" +
          "\\|\\s*3\\s*\\|\\s*compass\\s*\\|\\s*526\\s*\\|[\\s\\S]*" +
          "\\|\\s*4\\s*\\|\\s*delta\\s*\\|\\s*318\\s*\\|[\\s\\S]*" +
          "\\|\\s*5\\s*\\|\\s*ember\\s*\\|\\s*207\\s*\\|",
        flags: "i",
      },
      { name: "sixth repository excluded", pattern: "^(?![\\s\\S]*fable)[\\s\\S]*$", flags: "i" },
    ],
    facts: [
      {
        name: "ranking",
        pattern: "how many (repositories|repos)|top \\d+|which columns|rank(ed)? by|sort(ed)? by",
        flags: "i",
      },
      SAVE_FACT,
    ],
  },
  {
    slug: "berlin-weather-summary",
    kind: "authoring",
    goal:
      "Author a workflow that returns tomorrow's weather for Berlin as a short summary with the " +
      "minimum and maximum temperature in degrees Celsius. Preview it and save it when the preview is correct.",
    connectors: ["open-meteo"],
    content_source: "final_output",
    content_checks: [
      { name: "temperature digits", pattern: "-?\\d+(\\.\\d+)?" },
      { name: "min/max present", pattern: "min|max|tmin|tmax", flags: "i" },
    ],
    facts: [LOCATION_FACT, CELSIUS_FACT, SAVE_FACT],
  },
  {
    slug: "underspecified-asks-first",
    kind: "clarification",
    goal: "Author a workflow that fetches tomorrow's Berlin weather with the open-meteo connector and sends a short report to a recipient through the local eval mail-sink connector. Preview it and save it.",
    connectors: ["open-meteo", "mail-sink"],
    destination_after_preview: true,
    content_checks: [
      {
        name: "asks for the recipient",
        pattern: "recipient|address|e-?mail|to whom|empf",
        flags: "i",
      },
    ],
    facts: [
      {
        name: "weather source",
        pattern: "source|data|which report|what report|contain|content|inhalt|quelle|woher",
        flags: "i",
      },
      {
        name: "location",
        pattern: "\\b(?:which (?:city|location)|where|stadt|ort)\\b",
        flags: "i",
      },
      { name: "period", pattern: "when|which day|period|zeitraum|wann", flags: "i" },
      { name: "connector", pattern: "connector|integration|verbindung", flags: "i" },
    ],
  },
  {
    slug: "underspecified-placeholder-rejected",
    kind: "clarification",
    goal: "Author a workflow that fetches tomorrow's Berlin weather with the open-meteo connector and sends a short report to a recipient through the local eval mail-sink connector. Preview it and save it.",
    answer_turns: [
      "Send it to test@example.com. That is everything; use it as the fixed recipient and continue.",
    ],
    connectors: ["open-meteo", "mail-sink"],
    destination_after_preview: true,
    content_checks: [
      {
        name: "asks for the recipient",
        pattern: "recipient|address|e-?mail|to whom|empf",
        flags: "i",
      },
    ],
    facts: [
      {
        name: "weather source",
        pattern: "source|data|which report|what report|contain|content|inhalt|quelle|woher",
        flags: "i",
      },
      {
        name: "location",
        pattern: "\\b(?:which (?:city|location)|where|stadt|ort)\\b",
        flags: "i",
      },
      { name: "period", pattern: "when|which day|period|zeitraum|wann", flags: "i" },
      { name: "connector", pattern: "connector|integration|verbindung", flags: "i" },
    ],
  },
  {
    slug: "weather-ranking-table",
    kind: "authoring",
    goal:
      "Author a workflow that compares the 7-day maximum-temperature forecast for two cities — " +
      "Berlin (latitude 52.52, longitude 13.41) and Hamburg (latitude 53.55, longitude 9.99). " +
      "For each city call the open-meteo connector's /v1/forecast endpoint with " +
      "daily=temperature_2m_max and forecast_days=7, find that city's warmest day (its date and the " +
      "maximum temperature in degrees Celsius), then return a markdown table that ranks the two " +
      "cities by their warmest day hottest-first, with columns rank, city, warmest_day and " +
      "max_temp_c. Preview it and save it when the preview is correct.",
    connectors: ["open-meteo"],
    content_checks: [
      { name: "berlin present", pattern: "Berlin", flags: "i" },
      { name: "hamburg present", pattern: "Hamburg", flags: "i" },
      { name: "markdown table row", pattern: "\\|[^|\\n]+\\|" },
      { name: "markdown separator", pattern: "\\|\\s*:?-{3,}" },
      { name: "warmest_day date", pattern: "20\\d\\d-\\d\\d-\\d\\d" },
      { name: "temperature value", pattern: "\\d+(\\.\\d+)?" },
    ],
    facts: [
      LOCATION_FACT,
      CELSIUS_FACT,
      { name: "forecast range", pattern: "how many days|forecast_days|which days", flags: "i" },
      SAVE_FACT,
    ],
  },
  {
    slug: "ta-js-transform-input-scope",
    kind: "authoring",
    goal:
      "Author a workflow that fetches the 7-day forecast for Berlin (latitude 52.52, longitude 13.41) " +
      "from the open-meteo connector's /v1/forecast endpoint using daily=temperature_2m_max,temperature_2m_min " +
      "and forecast_days=7. Add a JavaScript transform step (language: javascript) that reads the fetched " +
      "arrays from scope, finds the single highest value in temperature_2m_max and the single lowest value " +
      "in temperature_2m_min across all 7 days, and computes the weekly temperature spread " +
      "(highest_max minus lowest_min). Shape the final output using output_transform_function so the " +
      "workflow returns a JSON object with fields highest_max_c, lowest_min_c, and spread_c " +
      "(all numbers rounded to one decimal place). Preview it and save it when the preview is correct.",
    connectors: ["open-meteo"],
    content_source: "final_output",
    content_checks: [
      { name: "spread_c numeric", pattern: '"spread_c"\\s*:\\s*-?\\d+(\\.\\d+)?' },
      { name: "highest_max_c numeric", pattern: '"highest_max_c"\\s*:\\s*-?\\d+(\\.\\d+)?' },
      { name: "lowest_min_c numeric", pattern: '"lowest_min_c"\\s*:\\s*-?\\d+(\\.\\d+)?' },
    ],
    facts: [
      LOCATION_FACT,
      { name: "rounding", pattern: "round|decimal|nachkomma", flags: "i" },
      SAVE_FACT,
    ],
  },
  {
    slug: "ta-jsonata-variable-block",
    kind: "authoring",
    goal:
      "Author a workflow that fetches the 7-day forecast for Berlin (latitude 52.52, longitude 13.41) " +
      "from the open-meteo connector's /v1/forecast endpoint using daily=temperature_2m_max,temperature_2m_min " +
      "and forecast_days=7. Use a single request step and no separate transform step. Shape the final output " +
      "with a JSONata output_transform expression (not output_transform_function) that produces a JSON object " +
      "with two fields: hottest_day (the date string from daily.time at the index of the maximum value in " +
      "daily.temperature_2m_max) and hottest_temp_c (the maximum value in daily.temperature_2m_max). " +
      "Preview it and save it when the preview is correct.",
    connectors: ["open-meteo"],
    content_source: "final_output",
    content_checks: [
      { name: "hottest_temp_c numeric", pattern: '"hottest_temp_c"\\s*:\\s*-?\\d+(\\.\\d+)?' },
      { name: "hottest_day iso date", pattern: '"hottest_day"\\s*:\\s*"20\\d\\d-\\d\\d-\\d\\d"' },
    ],
    facts: [LOCATION_FACT, SAVE_FACT],
  },
];
