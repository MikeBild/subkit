# PROJ-12 design: knowledge already in the history is not preloaded again

## Components

- **Changes**
  - `apps/engine/src/knowledge/types.ts`: `KnowledgeSearchHit` gains `fingerprint`, `KnowledgeChunkView` gains `id` and `fingerprint`.
  - `knowledge/search-fts.ts`, `knowledge/search-vectors.ts`, `knowledge/bundle-service.ts`: select `kc.fingerprint` (and `kc.id` for the chunk list).
  - `conversations/tools/engine-api/knowledge-sources.ts`: `search_knowledge` hits already pass the hit through (now with `fingerprint`); `read_knowledge` chunks gain `id` and `fingerprint`.
  - `api/operations/knowledge-content.ts`: the HTTP search and chunk responses keep their current fields (the new fields are left out in `toBody`), so the public API does not change.
  - `llm/types.ts` `IncludedKnowledgeChunk` and `context-assembler/loaders.ts` `loadKnowledgeChunks`: carry `fingerprint`.
  - `conversations/loop/preflight.ts`: after the history that is sent is final (text-only pruning and auto-compaction included), the turn prompt is the assembled prompt without the knowledge already in that history. `preflightTurn` returns this prompt; `loop/index.ts` uses it for the attempt.
- **New**
  - `knowledge/core/in-history.ts` (pure, exported from `knowledge/index.ts`): `knowledgeInHistory(messages)` reads the chunk refs from `search_knowledge` / `read_knowledge` tool results.
  - `llm/runtime/context-assembler/knowledge-in-history.ts` (pure, exported from `llm/index.ts`): `omitKnowledgeInHistory(prompt, refs)` removes the preloaded sections and adds the count line.

## Types and functions

```ts
type KnowledgeRef = `${string}:${string}`;               // `${chunk_id}:${fingerprint}`
function knowledgeRef(c: { id: string; fingerprint: string }): KnowledgeRef;
function knowledgeInHistory(messages: readonly ModelMessage[]): ReadonlySet<KnowledgeRef>;
function omitKnowledgeInHistory<P extends EnhancedPrompt>(prompt: P, present: ReadonlySet<KnowledgeRef>): P;
const knowledgeAlreadyAboveLine = (n: number) =>
  `${n} matching knowledge passages are already in this conversation above.`;
```

- `knowledgeInHistory` walks the JSON value of every `tool-result` part whose `toolName` is `search_knowledge` or `read_knowledge` (through the untrusted frame) and collects every object with a string `id`, a string `fingerprint` and its text (`snippet` or `content`) as a string. An entry the output cap replaced (`"[omitted: …]"` stub), dropped (array cut) or that lost a field to a stub does not count (edge case). Elided replay stubs carry no entries.
- `omitKnowledgeInHistory` keeps the prompt unchanged when nothing matches. Otherwise it removes the section `formatKnowledgeChunk(kc)` of each matching chunk from `system_sections` and `system`, puts the count line where the first removed section was (volatile), and lowers `token_counts.knowledge/system/total` and `included_knowledge_*`. It returns a new prompt; the assembled prompt stays untouched, so after an auto-compaction the check runs again on the original prompt (AC-3).

## Edges

- No new port. The history is the one `preflightTurn` already builds with `conversationMessages(p)`; nothing is stored (AC-5).

## Inputs and triggers

- Preload: `context-assembler.ts:208-228` fills `knowledgeChunks` from `loadKnowledgeChunks` for `flow === "converse"`; `render()` adds `vol(formatKnowledgeChunk(kc))` per chunk (`:444`). The prompt returns them as `included_knowledge_chunks`.
- History: `loop/preflight.ts:62-66` builds the messages that `loop/index.ts:149-165` hands to the attempt; text-only models get `chatHistoryWithoutTools` (no tool results, so nothing is omitted). Auto-compaction rebuilds them at `preflight.ts:102`.
- Tool results are replayed by `persistence/index.ts:733-840`: verbatim through `truncateForLlm` + `replayedToolOutput` (frame), or as elided stubs.

## Test plan

- Unit `knowledge/core/in-history.test.ts`: refs from framed `search_knowledge` and `read_knowledge` results; other tools ignored; entries with an `[omitted: …]` field or cut by `truncateForLlm` (real output of the cap) do not count; elided stub counts nothing.
- Unit `llm/runtime/context-assembler/knowledge-in-history.test.ts`: AC-2 line with N, section removed from `system` and `system_sections`, token counts; AC-4 different fingerprint or id keeps the chunk; no match keeps the prompt identical.
- Integration `conversations/tests/knowledge-in-history.integration.test.ts` (real turns, mock model):
  - AC-1: turn 1 calls `search_knowledge`, turn 2 asks a question whose preload returns the same chunk; the turn-2 system has no preloaded section for it and has the AC-2 line, and the chunk appears once in what is sent.
  - AC-3: after `compactConversation` removed the tool result, the next turn preloads the chunk again.
  - AC-4: after the source is refreshed with changed content, the next turn preloads the chunk again.
  - `read_knowledge` result also suppresses the preload (AC-1, both tools).
- Unit for `read_knowledge` output: chunks carry `id` and `fingerprint`.

## Decisions

- Filter after assembly, in preflight, instead of inside the assembler: only preflight knows the final history (compaction happens there after assembly). The result equals not adding the chunk.
- No refill of the freed preload budget with lower-ranked hits: the spec only asks to leave chunks out.
- HTTP search/chunk responses stay as they are; only the chat tools gain the fields the spec names.
