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
- AC-1: Before the preload adds a chunk, it checks whether the same chunk (same chunk id and same stored fingerprint, `knowledge_chunks.fingerprint`) appears in a `search_knowledge` or `read_knowledge` tool result in the history that the turn will send. Both tool results carry the `id` and `fingerprint` of each chunk. Such chunks are left out of the preload, even when the tool result showed only an excerpt. Proof: an integration test with one turn that calls `search_knowledge` and a second turn whose preload would return the same chunk; the second prompt contains the chunk once.
- AC-2: When chunks are left out, the preload adds one line: "N matching knowledge passages are already in this conversation above."
- AC-3: After compaction removed the tool result, the chunk is preloaded again.
- AC-4: A chunk whose source changed since the tool result (different fingerprint or chunk id) is preloaded again.
- AC-5: The check works on the history that is actually sent to the model in this turn, so it needs no extra state in the database.

## Edge cases
- A tool result truncated by the output cap: count only the chunks whose entry survived the cap whole.

## Out of scope
- User memory, personal notes, skills, MCP briefings.

## Decisions
- No persisted "already sent" store, because the history the turn sends is the source of truth.
- An excerpt in a tool result counts as "already in this conversation", because excerpts depend on the query.

## Open questions
- None.
