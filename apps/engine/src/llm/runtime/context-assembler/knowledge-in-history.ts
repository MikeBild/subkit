import {
  type KnowledgeRef,
  knowledgeAlreadyAboveLine,
  partitionPreload,
} from "../../../knowledge/index.ts";
import { countTokens } from "../../accounting/index.ts";
import type { EnhancedPrompt } from "../../types.ts";
import { formatKnowledgeChunk } from "./formatters.ts";

const SECTION_GAP = "\n\n";

type Section = { text: string; volatile: boolean };

function replaceSection(system: string, text: string, by: string | null): string | null {
  const needle = `${SECTION_GAP}${text}`;
  const at = system.indexOf(needle);
  if (at < 0) return null;
  const replacement = by === null ? "" : `${SECTION_GAP}${by}`;
  return `${system.slice(0, at)}${replacement}${system.slice(at + needle.length)}`;
}

/**
 * The prompt without the preloaded knowledge chunks the history already shows (same chunk id
 * and stored fingerprint). The first left-out section becomes one line that counts them. The
 * given prompt is not changed; without a match it is returned as is.
 */
export function omitKnowledgeInHistory<P extends EnhancedPrompt>(
  prompt: P,
  present: ReadonlySet<KnowledgeRef>,
): P {
  const { omitted } = partitionPreload(prompt.included_knowledge_chunks, present);
  const left = omitted
    .map((kc) => ({ id: kc.id, text: formatKnowledgeChunk(kc) }))
    .filter(({ text }) => prompt.system.includes(`${SECTION_GAP}${text}`));
  if (left.length === 0) return prompt;

  const line = knowledgeAlreadyAboveLine(left.length);
  const firstText = left[0]?.text;
  const removed = new Set(left.map(({ text }) => text));
  const leftIds = new Set(left.map(({ id }) => id));
  const system = left.reduce(
    (text, section) =>
      replaceSection(text, section.text, section.text === firstText ? line : null) ?? text,
    prompt.system,
  );
  const sections: Section[] | undefined = prompt.system_sections?.flatMap((section) => {
    if (!removed.has(section.text)) return [section];
    return section.text === firstText ? [{ text: line, volatile: true }] : [];
  });
  const kept = prompt.included_knowledge_chunks.filter((kc) => !leftIds.has(kc.id));
  const removedTokens = left.reduce((sum, { text }) => sum + countTokens(text), 0);
  const systemDelta = countTokens(line) - removedTokens;

  return {
    ...prompt,
    system,
    ...(sections ? { system_sections: sections } : {}),
    token_counts: {
      ...prompt.token_counts,
      system: prompt.token_counts.system + systemDelta,
      total: prompt.token_counts.total + systemDelta,
      knowledge: kept.reduce((sum, kc) => sum + kc.tokens, 0),
    },
    included_knowledge_chunk_ids: kept.map((kc) => kc.id),
    included_knowledge_chunks: kept,
  };
}
