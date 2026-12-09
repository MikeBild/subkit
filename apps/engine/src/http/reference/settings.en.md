---
slug: settings
title: Settings
summary: Look up each engine setting, its description, and its default.
section: reference
order: 2
audience: public
---
## Filesystem object store

On a single device, the engine can keep files and offloaded results in a folder instead of an S3-compatible object store. Set two environment variables before the engine starts:

| Variable | Setting | Value |
| -------- | ------- | ----- |
| `OBJECT_STORAGE_BACKEND` | `storage.backend` | `filesystem` (default `s3`) |
| `OBJECT_STORAGE_ROOT` | `storage.filesystem.root` | absolute folder, for example `<app data>/local/<workspace>/files` |

Both are bootstrap-only: they come from the environment on every start, a stored revision cannot change them, and the settings APIs refuse to write them. The `storage.object_store` values are not needed in this mode.

- **Startup check:** the parent folder must exist. The engine creates the folder with mode `0700`, tightens an existing one to `0700`, and proves it can write, read, delete and hard-link inside it. If a check fails, the engine does not start and names the reason (`root_parent_missing`, `root_not_directory`, `root_not_writable`, `root_cross_device`, `root_no_hard_links`) with a remedy.
- **Writes:** each object is written to a staging file, flushed to disk, then linked into place, so a reader sees the whole object or nothing. An existing key is never overwritten. Files get mode `0600`, folders `0700`.
- **Keys:** every key segment is encoded to lowercase ASCII (`a-z`, `0-9`, `.`, `_`, `-`, other bytes as `%xx`), so keys that differ only in case or Unicode form stay apart on case-insensitive disks, and Windows reserved names are safe. `..`, empty segments and absolute keys are refused, and a link that leads outside the folder is never followed.
- **Backup:** the folder is the whole object store; copy it together with the database dump.
- **Not supported:** network drives, cloud-synced folders and disks without hard links, such as exFAT.

## Set up AI in four steps

Every surface sets up AI the same way: connect a provider, choose the model, set a fallback, set the monthly budget.

- **Cockpit:** **Settings** › **AI & models**. The page lists your providers, one searchable list of all models their keys reach with a price per typical reply, the fallback and the monthly budget. Role assignments, price overrides and defaults for all workspaces sit under **Advanced**.
- **CLI:** `subkit ai setup` walks through the four steps. `subkit ai models` lists every reachable model with its price per reply, `subkit ai use <model> --fallback <model>` saves the choice, `subkit ai budget set <amount|none>` sets the limit in US dollars.
- **SubKit Desktop:** **Settings** › your server › **AI & models** opens the same Cockpit page.
- **API:** `GET /v1/settings/ai/setup` returns providers, priced models, the selection, the budget and the next step; `PUT /v1/settings/ai/selection` saves the model and fallback.
- **Model check:** a new connection and a newly chosen model first get a short test request. If the model does not answer, setup names why: `ai_connection_key_rejected`, `ai_connection_quota_exhausted` (no credit or quota left), `ai_connection_model_not_found`, `ai_connection_timeout` or `ai_connection_model_refused`, with the provider’s reason. A short rate limit still passes. When a smaller model of the same connection answers, the response carries `suggested_model`; send it with `switched_from` to switch, or send `check: "skip"` to continue anyway. After 20 seconds the choice is saved and the check finishes in the background; `GET /v1/settings/ai/selection/check` and the chat show its result.

The model list comes live from each provider’s key and is cached for ten minutes. Gateways such as OpenRouter, Vercel, LiteLLM or Bifrost show an estimate from the price list for models SubKit knows. Providers without a model list, such as Azure deployments, accept a typed model or deployment ID. A model without a known price is not counted toward the budget; add its price under **Advanced** or on the **Usage** page. The chosen model answers chat and also drafts, background steps, reviews and summaries unless a role has its own assignment. Anthropic and OpenAI don’t let other apps such as SubKit use a Claude or ChatGPT subscription without their approval, so SubKit uses an API key billed by usage.

## Manage named AI connections

`subkit ai providers` lists the available presets with their IDs, groups and server addresses. Run `subkit ai connections add --preset ollama` to save a local Ollama connection. For providers such as `--preset groq`, SubKit reads the API key from a hidden prompt or standard input. For your own server, use a preset such as `--preset other-openai --base-url https://gateway.example.test/v1 --with-key`. For local servers, `localhost` refers to the computer or container running the engine.

`subkit ai connections list --json` lists the connections in your workspace. To save one, run `subkit ai connections add --name "Team gateway" --kind openai_compatible --base-url https://gateway.example.test/v1 --with-key`. Enter the API key at the hidden prompt or pass it on standard input.

`subkit ai connections models <id> --json` reads the model list offered by the connection. Add `--model <model-id>` to show the context window and capabilities advertised for one model. Ollama reads these from its native model metadata. OpenRouter also reports input and output prices in USD per million tokens. Missing information appears as unknown. This lookup does not generate tokens.

Run `subkit ai connections edit <id> --name "Team"` to rename a connection. Use `--with-key` to rotate its key or `--remove-key` to revoke it. When switching servers with `--base-url` or restoring the provider URL with `--default-url`, replace or remove any saved key in the same command. The engine switches keys after the replacement key grants access to a protected model catalog or OpenRouter verifies it through its key API. If the check fails or the server has no protected verification endpoint, the current key stays active.

For a direct connection linked to the workspace’s AI access, change or remove its key under workspace AI access. Removing the connection removes its role assignments and leaves the workspace’s key available.

Run `subkit ai connections test <id> --model <model-id>` to preview the checks and their estimated cost. Add `--run` to test streaming, tool calls and strict structured output. When the model advertises embeddings, the engine checks those as well. Each check sends one short request. Use `--max-usd <amount>` to approve a known estimate or `--allow-unknown-cost` if the provider has no price for this model. The workspace spending limit applies. The connection stores the latest result and suggested roles. Test again after changing the server address or key. A timeout or authentication error leaves the affected check unverified.

When the model passes the streaming check, SubKit suggests it for chat and summaries. A tested model without confirmed tool support replies in chat with text. Workflow design also requires passing the tool and structured output checks.

For Ollama, the model catalog shows the maximum the model supports. After the checks, the capability report reads the context window allocated to the loaded model from the server. If the server does not report this value, the context size in the test result is unknown.

`subkit ai connections remove <id>` removes the connection and revokes any key stored specifically for it. Lists and responses show connection details and whether a key is stored.

Run `subkit ai roles list --json` to see model assignments in priority order. Use `subkit ai roles set chat <connection-id>/<model> <fallback-id>/<model>` to set the order. A role accepts up to three targets, including the same model on different servers. Chat, workflow authoring, judging and summarization use their respective roles. An explicit assignment takes precedence over existing settings. Run `subkit ai roles set chat --clear` to use the existing configuration for that role again. Remove a connection from all roles before deleting it.

In chat or MCP, `ai_connection_status` shows the default chat model, its fallback and the latest capability checks for each connection. It requires `settings:read`. Use `get_llm_usage` to see which model answered a past call. For a named connection, the entry also includes the connection ID so you can distinguish servers that offer the same model.

For named connections, usage reports and the monthly budget use the estimated cost recorded for each call. Locally installed Ollama models have no model fee. When a gateway supplies a rate, the estimate includes its token prices and per-request fee. Reports count calls with unknown cost separately. Changing or removing a connection preserves the costs already recorded.

## Workspace approval settings

Two workspace settings decide when a person approves an action. Both live under **Settings → Team & costs → Rules**, only administrators change them, and neither is part of the engine configuration below:

| Setting | Covers | Default |
| --- | --- | --- |
| **Your rules** | Requests to external systems and desktop actions. | Asks before writes. |
| **Allow changes to SubKit from AI clients without asking** | Reversible create and update tools an AI client calls directly over MCP. Deleting, revoking, accepting proposals, credentials, and “Ask before writing” still ask. | Off. |

“When SubKit asks” describes both settings and lists every tool by class.

The reference below is generated from the engine configuration schema.
