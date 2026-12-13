# chat-tools-on-every-connection-kind

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Chat with tools on any kind of AI connection, not only OpenAI  
**Who:** Workspace admin  
**Given:** One workspace whose chat route uses gpt-6.2-astra behind an OpenAI-compatible server, and one whose chat route uses gemini-4-carbon on a Gemini connection. Provider HTTP is a contract-faithful fixture.  
**When:** Start a conversation whose first turn calls a tool, then lets the model answer.  
**Read back through:** Engine HTTP conversation API, a local OpenAI-compatible server and the Gemini HTTP fixture  
**Status:** spec only, waiting for a harness · The OpenAI client applied OpenAI's model rules by name to every OpenAI-protocol server, so an OpenAI model name behind a compatible server failed the same way as on subkit-cloud.

**Then (acceptance criteria):**

1. A chat turn with a tool completes on an OpenAI-compatible server, also for an OpenAI model name.
2. A chat turn with a tool completes on a Gemini connection.
3. Compatible servers receive no OpenAI-only request options.

Harness: [`apps/engine/src/tests/journeys/chat-tools-across-providers.journey.test.ts`](../../../apps/engine/src/tests/journeys/chat-tools-across-providers.journey.test.ts)
