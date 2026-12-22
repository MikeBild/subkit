import type { SuiteOutcome } from "../core/outcome.ts";
import type { TriggerKind, VerificationProfile } from "../core/plan.ts";

export interface ReleaseSubject {
  readonly release: string;
  readonly revision: string;
  readonly runnerRevision: string;
  readonly platform: string;
  readonly artifactSha256: string;
}

export interface Ticket {
  readonly id: string;
  readonly receiptPath: string;
  readonly receiptToken: string;
}

export interface Receipt extends ReleaseSubject {
  readonly id: string;
  readonly journey: string;
  readonly outcome: SuiteOutcome;
  readonly observed: string;
  readonly evidence: readonly { readonly url: string; readonly sha256: string }[];
}

export interface SofakitClient {
  openInitial(
    profile: VerificationProfile,
    kind: TriggerKind,
    occurrence: string,
    release: ReleaseSubject,
  ): Promise<Ticket>;
  openRetest(
    profile: VerificationProfile,
    kind: TriggerKind,
    occurrence: string,
    release: ReleaseSubject,
    task: { readonly number: number; readonly finding: string; readonly fixRevision: string },
  ): Promise<Ticket>;
  submitReceipt(ticket: Ticket, receipt: Receipt): Promise<string>;
  handOffRegression(input: {
    readonly id: string;
    readonly number: number;
    readonly receiptId: string;
    readonly revision: string;
  }): Promise<void>;
  callTool(name: string, args: Record<string, unknown>): Promise<unknown>;
}

/** An HTTP answer the broker refused; keeps the status and body so callers can tell refusals apart. */
export class BrokerRefusal extends Error {
  constructor(
    readonly path: string,
    readonly status: number,
    readonly body: string,
  ) {
    super(`${path} answered ${status}: ${body.slice(0, 300)}`);
  }
}

/** The broker knows no factory task for the retested issue, so the retest cannot be bound to one. */
export function isTaskNotFound(error: unknown): boolean {
  if (!(error instanceof BrokerRefusal) || error.status !== 404) return false;
  try {
    return (JSON.parse(error.body) as { error?: unknown })?.error === "task_not_found";
  } catch {
    return false;
  }
}

function isConnectionReset(error: unknown): boolean {
  const seen = new Set<unknown>();
  while (error && typeof error === "object" && !seen.has(error)) {
    seen.add(error);
    const failure = error as { code?: unknown; message?: unknown; cause?: unknown };
    if (
      failure.code === "ECONNRESET" ||
      (typeof failure.message === "string" && /\bECONNRESET\b/.test(failure.message))
    )
      return true;
    error = failure.cause;
  }
  return false;
}

export function sofakitClient(options: {
  baseUrl: string;
  token: string;
  repo: string;
  workspace?: string;
}): SofakitClient {
  const base = options.baseUrl.replace(/\/+$/, "");
  const post = async (
    path: string,
    body: unknown,
    bearer: string,
    retryPolicy: "http" | "receipt" = "http",
  ): Promise<unknown> => {
    const receiptBody = retryPolicy === "receipt" ? JSON.stringify(body) : undefined;
    let last: BrokerRefusal | undefined;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      let response: Response;
      let text: string;
      try {
        response = await fetch(base + path, {
          method: "POST",
          headers: {
            authorization: `Bearer ${bearer}`,
            "content-type": "application/json",
            ...(options.workspace ? { "x-sofakit-workspace": options.workspace } : {}),
          },
          body: receiptBody ?? JSON.stringify(body),
        });
        text = await response.text();
      } catch (error) {
        if (retryPolicy !== "receipt" || !isConnectionReset(error) || attempt === 3) throw error;
        await Bun.sleep(attempt * 5000);
        continue;
      }
      if (response.ok) return text ? JSON.parse(text) : null;
      last = new BrokerRefusal(path, response.status, text);
      if (response.status < 500 && response.status !== 429) break;
      await Bun.sleep(attempt * 5000);
    }
    throw last ?? new Error(`${path} gave no answer`);
  };
  const ticketOf = (value: unknown): Ticket => {
    const data = value as Partial<Ticket>;
    if (!data?.id || !data.receiptToken || !data.receiptPath)
      throw new Error("SoFaKit returned no verification ticket");
    return { id: data.id, receiptPath: data.receiptPath, receiptToken: data.receiptToken };
  };
  const openInitial: SofakitClient["openInitial"] = async (profile, kind, occurrence, release) => {
    const journey = profile.journeys[0]!;
    return ticketOf(
      await post(
        "/verification/initial",
        {
          profile,
          trigger: { kind, occurrence, journey: journey.id, platform: journey.platform, release },
        },
        options.token,
      ),
    );
  };
  return {
    openInitial,
    async openRetest(profile, kind, occurrence, release, task) {
      const journey = profile.journeys[0]!;
      try {
        return ticketOf(
          await post(
            "/verification/trigger",
            {
              profile,
              trigger: {
                kind,
                occurrence,
                journey: journey.id,
                platform: journey.platform,
                task,
                release,
              },
            },
            options.token,
          ),
        );
      } catch (error) {
        // Issues without a factory task (no factory label) are still retested when they close.
        if (!isTaskNotFound(error)) throw error;
        return openInitial(profile, kind, occurrence, release);
      }
    },
    async submitReceipt(ticket, receipt) {
      const result = (await post(ticket.receiptPath, receipt, ticket.receiptToken, "receipt")) as {
        state?: string;
      };
      return result?.state ?? "unknown";
    },
    async callTool(name, args) {
      const response = (await post(
        "/mcp",
        {
          jsonrpc: "2.0",
          id: crypto.randomUUID(),
          method: "tools/call",
          params: { name, arguments: args },
        },
        options.token,
      )) as {
        result?: { isError?: boolean; structuredContent?: unknown; content?: { text?: string }[] };
        error?: { message?: string };
      };
      if (response?.error) throw new Error(`${name}: ${response.error.message ?? "failed"}`);
      const result = response?.result;
      if (!result || result.isError)
        throw new Error(`${name}: ${result?.content?.[0]?.text?.slice(0, 300) ?? "failed"}`);
      return result.structuredContent ?? JSON.parse(result.content?.[0]?.text ?? "null");
    },
    async handOffRegression(input) {
      await post(
        "/verification/initial/repair",
        {
          repo: options.repo,
          number: input.number,
          id: input.id,
          receiptId: input.receiptId,
          revision: input.revision,
          confirmation: "confirmed",
        },
        options.token,
      );
    },
  };
}
