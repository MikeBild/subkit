# chat-choose-configured-model

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Switch the open conversation to another of the workspace's chat models from any surface  
**Who:** Workspace member  
**Given:** A workspace whose chat route lists gpt-6.2-astra on an OpenAI connection and claude-opus-5-5 on an Anthropic connection. Provider HTTP is a contract-faithful fixture.  
**When:** Start a conversation, try to set a model that is not in the chat route, then pick claude-opus-5-5 and send the next message.  
**Read back through:** Engine HTTP conversation API, MCP conversation tools, the CLI /model command and the Cockpit composer (also in SubKit Desktop), with a provider HTTP fixture  
**Status:** spec only, waiting for a harness · The composer showed the raw model id and offered no choice, and the engine ignored a conversation's model once a chat route existed.

**Then (acceptance criteria):**

1. Only a model of the workspace's chat route can be stored for a conversation, over HTTP, MCP and the CLI alike.
2. The next turn runs on the chosen model; the other route models stay fallbacks.
3. Every surface names each model by its display name, for example GPT-6.2 Astra.

Harness: [`apps/engine/src/tests/journeys/openai-reasoning-chat-tools.journey.test.ts`](../../../apps/engine/src/tests/journeys/openai-reasoning-chat-tools.journey.test.ts)
