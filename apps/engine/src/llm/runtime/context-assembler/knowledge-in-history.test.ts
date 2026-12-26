import { describe, expect, test } from "bun:test";
import { knowledgeRef } from "../../../knowledge/index.ts";
import { countTokens } from "../../accounting/index.ts";
import type { EnhancedPrompt, IncludedKnowledgeChunk } from "../../types.ts";
import { formatKnowledgeChunk } from "./formatters.ts";
import { omitKnowledgeInHistory } from "./knowledge-in-history.ts";

const chunk = (id: string, fingerprint: string, snippet: string): IncludedKnowledgeChunk => ({
  id,
  knowledge_source_id: "s1",
  source_name: "Policies",
  source_tags: [],
  source_description: null,
  title: `Title ${id}`,
  path: `/${id}.md`,
  snippet,
  rank: 1,
  tokens: countTokens(snippet),
  fetched_at: null,
  fingerprint,
});

const A = chunk("a", "fa", "Refunds are paid within fourteen days.");
const B = chunk("b", "fb", "Invoices are sent on the first of the month.");

function prompt(chunks: IncludedKnowledgeChunk[]): EnhancedPrompt {
  const sections = [
    { text: "BASE SYSTEM", volatile: false },
    ...chunks.map((kc) => ({ text: formatKnowledgeChunk(kc), volatile: true })),
    { text: "TAIL", volatile: true },
  ];
  const system = `${sections.map((s) => s.text).join("\n\n")}\nappended note`;
  const systemTokens = countTokens(system);
  const knowledge = chunks.reduce((t, kc) => t + kc.tokens, 0);
  return {
    system,
    system_sections: [...sections, { text: "appended note", volatile: true }],
    messages: [{ role: "user", content: "question" }],
    token_counts: {
      system: systemTokens,
      skills: 0,
      knowledge,
      docs: 0,
      failures: 0,
      messages: 2,
      total: systemTokens + 2,
      recipe_bodies: 0,
      conventions: 0,
      prior_workflows: 0,
      references: 0,
    },
    included_skill_ids: [],
    included_chunk_ids: [],
    included_knowledge_chunk_ids: chunks.map((kc) => kc.id),
    included_skills: [],
    included_chunks: [],
    included_knowledge_chunks: chunks,
  };
}

const LINE = (n: number) =>
  `${n} matching knowledge passages are already in this conversation above.`;

describe("omitKnowledgeInHistory", () => {
  test("AC-1/AC-2: a chunk already in the history leaves the preload and one line says so", () => {
    const before = prompt([A, B]);
    const after = omitKnowledgeInHistory(before, new Set([knowledgeRef(A)]));
    expect(after.system).not.toContain(A.snippet);
    expect(after.system).toContain(B.snippet);
    expect(after.system).toBe(
      `BASE SYSTEM\n\n${LINE(1)}\n\n${formatKnowledgeChunk(B)}\n\nTAIL\nappended note`,
    );
    expect(after.system_sections?.map((s) => s.text)).toEqual([
      "BASE SYSTEM",
      LINE(1),
      formatKnowledgeChunk(B),
      "TAIL",
      "appended note",
    ]);
    expect(after.system_sections?.[1]?.volatile).toBe(true);
    expect(after.included_knowledge_chunk_ids).toEqual(["b"]);
    expect(after.included_knowledge_chunks).toEqual([B]);
    expect(after.token_counts.knowledge).toBe(B.tokens);
    expect(after.token_counts.total).toBeLessThan(before.token_counts.total);
    expect(after.token_counts.total - after.token_counts.system).toBe(
      before.token_counts.total - before.token_counts.system,
    );
  });

  test("AC-2: the line counts every passage left out, once", () => {
    const after = omitKnowledgeInHistory(
      prompt([A, B]),
      new Set([knowledgeRef(A), knowledgeRef(B)]),
    );
    expect(after.system).toBe(`BASE SYSTEM\n\n${LINE(2)}\n\nTAIL\nappended note`);
    expect(after.system.split(LINE(2))).toHaveLength(2);
    expect(after.included_knowledge_chunks).toEqual([]);
    expect(after.token_counts.knowledge).toBe(0);
  });

  test("AC-4: a different fingerprint or chunk id keeps the chunk", () => {
    const before = prompt([A]);
    const present = new Set([
      knowledgeRef({ id: "a", fingerprint: "changed" }),
      knowledgeRef({ id: "other", fingerprint: "fa" }),
    ]);
    expect(omitKnowledgeInHistory(before, present)).toBe(before);
  });

  test("AC-3: nothing in the history keeps the prompt as assembled", () => {
    const before = prompt([A, B]);
    expect(omitKnowledgeInHistory(before, new Set())).toBe(before);
  });

  test("the assembled prompt itself is not changed", () => {
    const before = prompt([A, B]);
    const snapshot = structuredClone(before);
    omitKnowledgeInHistory(before, new Set([knowledgeRef(A)]));
    expect(before).toEqual(snapshot);
  });
});
