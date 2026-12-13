# chat-openai-reasoning-model-uses-tools

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Chat on an OpenAI reasoning model that calls a tool  
**Who:** Workspace admin  
**Given:** A workspace with an OpenAI connection whose chat route uses gpt-6.2-astra, a model that serves function tools only on the OpenAI Responses API. Provider HTTP is a contract-faithful Responses fixture.  
**When:** Start a conversation whose first turn calls a tool, then lets the model answer.  
**Read back through:** Engine HTTP conversation API and provider HTTP fixture  
**Status:** spec only, waiting for a harness · Regression for the subkit-cloud chat failure after switching to gpt-6.2-astra: Chat Completions refused function tools for the model.

**Then (acceptance criteria):**

1. A chat turn on gpt-6.2-astra that calls a tool completes with the model's answer.
2. Every OpenAI request uses the Responses API with store=false.
3. The follow-up request carries the tool output and the encrypted reasoning of the previous step, with no item references.

Harness: [`apps/engine/src/tests/journeys/openai-reasoning-chat-tools.journey.test.ts`](../../../apps/engine/src/tests/journeys/openai-reasoning-chat-tools.journey.test.ts)
