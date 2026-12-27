import { describe, expect, test } from "bun:test";
import type { ModelMessage } from "ai";
import { buildElidedToolOutputStub } from "../../conversations/tool-output-elision.ts";
import { replayedToolOutput } from "../../conversations/tools/sdk-wrap/model-output.ts";
import { truncateForLlm } from "../../tools/truncate.ts";
import { knowledgeRef } from "./grounding.ts";
import { knowledgeInHistory } from "./in-history.ts";

const FP = (n: number) => n.toString(16).padStart(64, "0");

const hit = (id: string, fingerprint: string, snippet = "Refunds are paid within 14 days.") => ({
  id,
  knowledge_source_id: "11111111-1111-4111-8111-111111111111",
  source_name: "Policies",
  source_tags: [],
  source_description: null,
  title: "Refunds",
  path: "/refunds.md",
  snippet,
  rank: 0.5,
  fetched_at: "2026-12-01T00:00:00.000Z",
  fingerprint,
});

function toolTurn(tool: string, value: unknown): ModelMessage[] {
  return [
    {
      role: "assistant",
      content: [{ type: "tool-call", toolCallId: `call-${tool}`, toolName: tool, input: {} }],
    },
    {
      role: "tool",
      content: [
        {
          type: "tool-result",
          toolCallId: `call-${tool}`,
          toolName: tool,
          output: { type: "json", value: value as never },
        },
      ],
    },
  ];
}

describe("knowledgeInHistory", () => {
  test("AC-1: search_knowledge hits in a replayed, framed result count with id and fingerprint", () => {
    const output = replayedToolOutput("search_knowledge", {
      ok: true,
      data: { hits: [hit("c1", FP(1)), hit("c2", FP(2))] },
    });
    expect(output).toHaveProperty("untrusted_begin");
    expect(knowledgeInHistory(toolTurn("search_knowledge", output))).toEqual(
      new Set([
        knowledgeRef({ id: "c1", fingerprint: FP(1) }),
        knowledgeRef({ id: "c2", fingerprint: FP(2) }),
      ]),
    );
  });

  test("AC-1: read_knowledge chunks count with id and fingerprint", () => {
    const output = replayedToolOutput("read_knowledge", {
      ok: true,
      data: {
        source: { id: "s1", name: "Policies", slug: "policies", chunk_count: 1 },
        chunks: [
          {
            id: "c3",
            fingerprint: FP(3),
            ordinal: 0,
            title: null,
            path: null,
            content: "Full text.",
          },
        ],
      },
    });
    expect(knowledgeInHistory(toolTurn("read_knowledge", output))).toEqual(
      new Set([knowledgeRef({ id: "c3", fingerprint: FP(3) })]),
    );
  });

  test("results of other tools never count", () => {
    const output = { ok: true, data: { hits: [hit("c1", FP(1))] } };
    expect(knowledgeInHistory(toolTurn("search_docs", output)).size).toBe(0);
  });

  test("edge case: entries the output cap cut from the list do not count", () => {
    const hits = Array.from({ length: 30 }, (_, n) => hit(`c${n}`, FP(n)));
    const truncated = truncateForLlm({ ok: true, data: { hits } }, undefined, { store: false });
    expect(truncated.truncated).toBe(true);
    const refs = knowledgeInHistory(toolTurn("search_knowledge", truncated.data));
    const kept = (truncated.data as { data: { hits: Array<{ id?: string }> } }).data.hits
      .map((entry) => entry.id)
      .filter((id): id is string => typeof id === "string");
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.length).toBeLessThan(hits.length);
    expect([...refs].sort()).toEqual(
      kept.map((id) => knowledgeRef({ id, fingerprint: FP(Number(id.slice(1))) })).sort(),
    );
  });

  test("edge case: entries the output cap replaced by a stub do not count", () => {
    const chunks = [0, 1, 2].map((n) => ({
      id: `c${n}`,
      fingerprint: FP(n),
      ordinal: n,
      title: null,
      path: null,
      content: "y".repeat(5_000),
    }));
    const truncated = truncateForLlm({ ok: true, data: { chunks } }, undefined, { store: false });
    expect(truncated.truncated).toBe(true);
    expect(knowledgeInHistory(toolTurn("read_knowledge", truncated.data)).size).toBe(0);
    const partly = {
      ok: true,
      data: { chunks: [{ ...chunks[0], content: "[omitted: 5000 chars]" }] },
    };
    expect(knowledgeInHistory(toolTurn("read_knowledge", partly)).size).toBe(0);
  });

  test("an elided result counts nothing", () => {
    const stub = buildElidedToolOutputStub({
      tool: "search_knowledge",
      ref: "raw_1",
      original_size: 90_000,
      size_unit: "bytes",
    });
    expect(knowledgeInHistory(toolTurn("search_knowledge", stub)).size).toBe(0);
  });

  test("an entry without a fingerprint or text does not count", () => {
    const { fingerprint: _drop, ...noFingerprint } = hit("c1", FP(1));
    const { snippet: _gone, ...noText } = hit("c2", FP(2));
    const output = { ok: true, data: { hits: [noFingerprint, noText] } };
    expect(knowledgeInHistory(toolTurn("search_knowledge", output)).size).toBe(0);
  });
});
