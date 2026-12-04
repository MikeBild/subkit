import type { Citation } from "../../src/conversations/citations.ts";
import { checkSourceFaithful } from "../../src/conversations/source-faithful.ts";
import { knowledgeChunks, knowledgeSources } from "../../src/db/schema/index.ts";
import { getMockProvider } from "../../src/llm/mock-provider.ts";
import type { FixtureRecord, ValidationResult } from "../runner.ts";
import { Checks, withAuthoringEvalEnv } from "./shared/authoring-env.ts";

interface Case {
  label: string;
  text: string;
  judge: unknown;
  expect: {
    verdict: "pass" | "fail";
    paraphrase_faithful?: boolean | null;
    quotes_grounded?: boolean;
    reason_includes?: string;
    judge_called: boolean;
  };
}

interface Input {
  source_name: string;
  chunk: string;
  excerpt: string;
  cases: Case[];
}

function withSourceId(value: unknown, sourceId: string): unknown {
  return JSON.parse(JSON.stringify(value).replaceAll("$SOURCE", sourceId));
}

export async function validate(fixture: FixtureRecord): Promise<ValidationResult> {
  const input = fixture.input as Input;
  return withAuthoringEvalEnv("faithful_claims", async (env) => {
    const c = new Checks();
    const [source] = await env.db
      .insert(knowledgeSources)
      .values({
        tenant_id: env.tenant_id,
        name: input.source_name,
        slug: "eval-faithful-source",
        source_type: "inline",
        source_uri: "inline://eval-faithful",
        version: "v1",
      })
      .returning();
    if (!source) throw new Error("seed source failed");
    const [chunk] = await env.db
      .insert(knowledgeChunks)
      .values({
        tenant_id: env.tenant_id,
        knowledge_source_id: source.id,
        ordinal: 0,
        content: input.chunk,
        byte_size: input.chunk.length,
        fingerprint: "eval-faithful-0",
      })
      .returning();
    if (!chunk) throw new Error("seed chunk failed");

    const citations: Citation[] = [
      {
        id: chunk.id,
        source_type: "knowledge_chunk",
        source_name: input.source_name,
        excerpt: input.excerpt,
      },
    ];
    const judgeCalls = (): number =>
      getMockProvider().calls.filter((call) => call.flow === "judge").length;

    for (const testCase of input.cases) {
      const answer = withSourceId(testCase.judge, chunk.id);
      getMockProvider().generateOverrides.judge = () => answer;
      const before = judgeCalls();
      const verdict = await checkSourceFaithful({
        text: testCase.text,
        citations,
        tenant_id: env.tenant_id,
        db: env.db,
      });
      const called = judgeCalls() > before;
      const { expect } = testCase;
      c.check(
        verdict.verdict === expect.verdict,
        `${testCase.label}: verdict ${verdict.verdict}, expected ${expect.verdict} (${verdict.reason})`,
      );
      c.check(
        called === expect.judge_called,
        `${testCase.label}: judge ${called ? "was" : "was not"} asked`,
      );
      if (expect.paraphrase_faithful !== undefined) {
        const actual = verdict.checks.paraphrase_faithful ?? null;
        c.check(
          actual === expect.paraphrase_faithful,
          `${testCase.label}: paraphrase_faithful ${String(actual)}, expected ${String(expect.paraphrase_faithful)}`,
        );
      }
      if (expect.quotes_grounded !== undefined)
        c.check(
          verdict.checks.quotes_grounded === expect.quotes_grounded,
          `${testCase.label}: quotes_grounded ${String(verdict.checks.quotes_grounded)}`,
        );
      if (expect.reason_includes)
        c.check(
          verdict.reason.includes(expect.reason_includes),
          `${testCase.label}: reason "${verdict.reason}" lacks "${expect.reason_includes}"`,
        );
    }
    delete getMockProvider().generateOverrides.judge;

    if (c.failed) return { pass: false, reason: c.failed };
    return { pass: true, metrics: { cases: input.cases.length, judge_calls: judgeCalls() } };
  });
}
