# PROJ-12: Knowledge a chat already returned is not preloaded again

## Context
- `apps/engine/src/knowledge/core/grounding.ts:12` (`knowledgePreloadPlan`) preloads knowledge for the `converse` flow from the latest user text.
- `apps/engine/src/llm/runtime/context-assembler.ts:208-228` loads those chunks, and `:444` adds them to the volatile part of the system prompt (`vol(formatKnowledgeChunk(kc))`).
- `search_knowledge` and `read_knowledge` tool results are stored in the conversation history and replayed on later turns until compaction (`apps/engine/src/conversations/service/compact.ts:231`).
- User memory, personal notes and skills are out of scope: memory and notes are not in the history, and skills already have recency handling (`conversations/loop/skill-recency.ts:33`).

Target: Chat

## User stories
- As a workspace owner, I want a long chat about one topic not to pay twice for the same knowledge text.

## Acceptance criteria
- AC-1: Before the preload adds a chunk, it checks whether the same chunk (same chunk id and same stored fingerprint, `knowledge_chunks.fingerprint`) appears in a `search_knowledge` or `read_knowledge` tool result in the history that the turn will send. Both tool results carry the `id` and `fingerprint` of each chunk. Such chunks are left out of the preload, even when the tool result showed only an excerpt; the second prompt contains the chunk once. Proof: test apps/engine/src/conversations/tests/knowledge-in-history.integration.test.ts#AC-1/AC-2: after search_knowledge returned the chunk, the next prompt holds it once; test apps/engine/src/conversations/tests/knowledge-in-history.integration.test.ts#AC-1: a read_knowledge result also counts as already in the conversation
- AC-2: When chunks are left out, the preload adds one line: "N matching knowledge passages are already in this conversation above." Proof: test apps/engine/src/llm/runtime/context-assembler/knowledge-in-history.test.ts#AC-2: the line counts every passage left out, once
- AC-3: After compaction removed the tool result, the chunk is preloaded again. Proof: test apps/engine/src/conversations/tests/knowledge-in-history.integration.test.ts#AC-3: after compaction removed the tool result, the chunk is preloaded again
- AC-4: A chunk whose source changed since the tool result (different fingerprint or chunk id) is preloaded again: the next prompt contains its passage. Proof: test apps/engine/src/conversations/tests/knowledge-in-history.integration.test.ts#AC-4: after the source changed, the chunk is preloaded again; test apps/engine/src/llm/runtime/context-assembler/knowledge-in-history.test.ts#AC-4: a different fingerprint or chunk id keeps the chunk
- AC-5: The check works on the history that is actually sent to the model in this turn, so it needs no extra state in the database. Proof: test apps/engine/src/knowledge/core/in-history.test.ts#AC-1: search_knowledge hits in a replayed, framed result count with id and fingerprint

## Edge cases
- A tool result truncated by the output cap: count only the chunks whose entry survived the cap whole.

## Out of scope
- User memory, personal notes, skills, MCP briefings.

## Decisions
- No persisted "already sent" store, because the history the turn sends is the source of truth.
- An excerpt in a tool result counts as "already in this conversation", because excerpts depend on the query.

## Open questions
- None.
