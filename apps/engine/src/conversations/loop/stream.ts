import type { streamText, ToolSet } from "ai";
import { hostsOpenedInTurn } from "../../llm/index.ts";
import { runOutputGuardStream } from "../../llm/output-guard/index.ts";
import { createStreamScrubber } from "../../llm/output-guard/stream-scrub.ts";
import { logger } from "../../logging/index.ts";
import { recordLlmStepTimeout } from "../../observability/instrumentation.ts";
import { now } from "../../utils/clock.ts";
import {
  composingLabel,
  outputGuardContext,
  type ProseScan,
  scanProseChunk,
  streamErrorTimeoutBudget,
} from "../core/loop.ts";
import { LlmTimeoutError, timeoutBudgetOf, timeoutPhaseOf } from "../turn-failure.ts";
import { answeredDespiteToolChoice, throwForStreamError } from "./stream-result.ts";
import type { Attempt, TurnEnv } from "./types.ts";

type StreamResult = ReturnType<typeof streamText<ToolSet>>;

interface ForwardEnv extends Pick<TurnEnv, "events" | "engineUrl"> {
  readonly p: Pick<TurnEnv["p"], "runtime_context">;
}

export async function forwardTextStream(
  env: ForwardEnv,
  namedHosts: readonly string[],
  result: Pick<StreamResult, "fullStream">,
): Promise<void> {
  const { events, p } = env;
  const composingStart = now();
  let heartbeat: ReturnType<typeof setInterval> | null = setInterval(() => {
    events.push({
      type: "activity",
      phase: "composing",
      label: composingLabel(now() - composingStart),
    });
  }, 5_000);
  const stopHeartbeat = () => {
    if (heartbeat !== null) {
      clearInterval(heartbeat);
      heartbeat = null;
    }
  };
  const deltaScrubber = createStreamScrubber();
  let sent = "";
  let newStep = false;
  const send = (text: string) => {
    if (!text) return;
    const gap = newStep && sent !== "" && !sent.endsWith("\n\n") ? "\n\n" : "";
    newStep = false;
    sent = text.slice(-2);
    events.push({ type: "text_delta", text: gap + text });
  };
  try {
    let scan: ProseScan = { tail: "", scanFrom: 0, paragraphs: 0 };
    for await (const part of result.fullStream) {
      if (part.type === "finish-step") {
        send(deltaScrubber.flush());
        newStep = true;
        continue;
      }
      if (part.type === "tool-call") {
        send(deltaScrubber.flush());
        continue;
      }
      if (part.type !== "text-delta" || part.text.length === 0) continue;
      const chunk = part.text;
      stopHeartbeat();
      send(deltaScrubber.push(chunk));
      const step = scanProseChunk(scan, chunk);
      scan = step.scan;
      if (step.progressLabel) {
        events.push({ type: "activity", phase: "composing", label: step.progressLabel });
      }
      if (step.paragraph) {
        runOutputGuardStream(
          step.paragraph,
          outputGuardContext(env.engineUrl, p.runtime_context?.tenant_slug, [
            ...namedHosts,
            ...hostsOpenedInTurn(events),
          ]),
        );
      }
    }
  } catch {
  } finally {
    send(deltaScrubber.flush());
    stopHeartbeat();
  }
}

export async function consumeAttemptStream(
  env: TurnEnv,
  attempt: Attempt,
  result: StreamResult,
): Promise<void> {
  try {
    await forwardTextStream(env, attempt.namedHosts, result);
    const finishReason = await result.finishReason;
    if (finishReason === "length") env.signals.outputCut = true;
    if (finishReason === "error" && answeredDespiteToolChoice(attempt.capturedError)) {
      logger.warn({
        module: "llm",
        action: "converse.tool_choice_ignored",
        msg: "model answered in text although a tool call was required; keeping the answer",
        conversation_id: env.p.conversation_id,
        tenant_id: env.p.tenant_id,
        provider: attempt.provider,
        model: attempt.modelId,
      });
    }
    throwForStreamError(finishReason, attempt.capturedError);
  } catch (err) {
    if (attempt.timeoutError) throw attempt.timeoutError;
    const thrown = attempt.capturedError ?? err;
    const phase = thrown instanceof LlmTimeoutError ? null : timeoutPhaseOf(thrown);
    if (phase) {
      recordLlmStepTimeout({ phase });
      const timeoutBudget = streamErrorTimeoutBudget({
        phase,
        reportedBudget: timeoutBudgetOf(thrown),
        turnBudgetMs: attempt.turnBudgetMs,
        firstChunkMs: attempt.firstChunkTimeoutMs,
        chunkMs: attempt.chunkTimeoutMs,
      });
      if (timeoutBudget !== null)
        throw new LlmTimeoutError(phase, timeoutBudget, { cause: thrown });
    }
    throw thrown;
  }
  if (attempt.timeoutError) throw attempt.timeoutError;
}
