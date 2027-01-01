---
slug: mcp-clients
summary: Let an AI client such as Claude Code find and run your workflows.
order: 2
section: work
audience: public
---
## Connect AI clients via MCP

This chapter is for anyone who wants to use SubKit from an AI client such as Claude, ChatGPT, Cursor or Codex.
You register your engine there once as a server and sign in.
Afterwards the client finds and runs your workflows, with your permissions and with an entry in the history.

### External MCP Apps

External MCP Apps are disabled by default. A connector administrator may opt in per remote tool with `mcp.apps.enabled: true` and a binding containing the remote `tool`, its exact `ui://` `resource_uri`, and the SHA-256 digest of the exact HTML document (`sha256:<hex>`). At display time the engine requires all three to agree: the configured binding, the live tool `_meta.ui.resourceUri` declaration, and the fetched document digest. Only text/html (or the MCP Apps HTML MIME type) up to 512 KiB is accepted.

The Cockpit loads a bound app only from a successful originating tool call at `GET /v1/conversations/{conversation_id}/mcp-apps/{tool_call_id}`. The caller must be allowed to read both the conversation and its connector. The response contains only that call's result plus the bound resource; it never forwards tools or unrelated conversation data to the app.

For Claude Code, Codex, Cursor and other AI clients, SubKit is an MCP server: every approved workflow is a tool there, plus connectors, knowledge and skills – with the permissions of the access, nothing beyond. A write can require a one-time approval. For a connected MCP server, an administrator can choose which tools require a prompt in that workspace.

SubKit Desktop displays the approved app in an isolated frame alongside its originating tool call. In a web browser, the Cockpit displays the native tool result. Both views keep the original call order when tools finish at different times.

### What this MCP connection provides

The HTTP address accepts MCP revision `2026-07-28`. It provides tools, prompts, resources with subscriptions and completion. A conversation that takes longer can return an MCP task. The client reads its state with `tasks/get`, sends a pending answer with `tasks/update` and can stop it with `tasks/cancel`. A completed task includes its final result.

Before signing in, a client or administrator can read public connection metadata at `https://<your-engine>/mcp/server-card`. It identifies the server and its HTTP address. It never exposes a workspace's tools or resources.

If SubKit needs information before it can continue, it asks through MCP elicitation when the client supports a form or a URL. Otherwise the result tells you where to continue in the Cockpit.

An MCP task is the protocol record of one conversation call. It is different from a SubKit task, which is a saved goal with its own runs and schedule.

SubKit also publishes an active workspace skill through Skills over MCP only when someone has explicitly marked it for MCP publication. A client sees only skills it may read, with the current version and its supporting files. An MCP Apps host can display the result of `get_execution` in the same card as the Cockpit. A polling client can subscribe to `execution.finished` for one run it may read. Start with a null cursor, keep the returned cursor and pass it to the next poll.

`subkit skills discover-mcp <connector-id>` and `POST /v1/skills/discover-mcp` import only SDK-verified static remote skills as inactive, reviewable drafts. Repeating the same package hash does not duplicate a draft. Discovery never publishes a remote skill automatically.

### Experimental CSV files pilot

To use `ingest_csv_file`, the client must advertise `io.modelcontextprotocol/files` in its MCP HTTP request (2026-07-28). The credential needs the `mcp:admin` scope and the `file:write` permission, and the engine must allow writes. The tool accepts one inline CSV file (`text/csv`, up to 5 MiB), verifies its size and SHA-256 digest, and stores it through the standard file intake and scanning process.

External MCP connectors receive a CSV only after their administrator sets `mcp.files_pilot: true` on that connector and the remote handshake advertises `io.modelcontextprotocol/files`. A workflow uses the local-reference form `{ "$subkit_file_id": "<file-id>" }`; SubKit requires `file:read`, a live tenant-local CSV, and an argument explicitly marked `x-mcp-file` for `text/csv` in that remote tool's manifest. It replaces only that declared argument with an inline, digest-bound FileInput. Other types, unmarked arguments and arbitrary upload targets are refused.

### What you need

- The MCP address of your engine. Every engine has exactly one:

  ```text
  https://<your-engine>/mcp
  ```

  On SubKit Cloud it is `https://subkit-cloud.mikebild.dev/mcp`, always without `/cockpit`.
  Your own engine address may use HTTPS or HTTP.
- An account whose role allows MCP access. Without it, the sign-in ends with `access_denied`.
- An AI client that supports remote MCP servers over HTTP. If it can only start local servers, see "Connect with an API key".

### Choose how to sign in

| Way | When | What you do |
| --- | --- | --- |
| **Browser sign-in (OAuth)** | SubKit Cloud and engines with an identity provider | Enter the address. The client opens your browser, where you sign in and consent. In the cloud, select **Sign in with an account**. |
| **API key** | Clients that use a key, and engines without an identity provider | Enter a key in the client as a bearer token. |

Use the browser sign-in when you can. You copy no key, a consent page shows what the client may do, and the access renews itself.
An API key, by contrast, is long-lived access that sits on your machine.

### Connect with browser sign-in

1. In your client, add a remote MCP server with the address `https://<your-engine>/mcp` and name it `subkit`.
2. In the browser window the client opens, sign in the same way as in the Cockpit.
3. On the page **Allow access**, check which client wants access to which workspace.
4. Check the boxes for what the client may do. **Read** is always on.
5. Select **Allow**. The browser returns to your client.

Where you add the server depends on the client:

- **claude.ai:** the settings for connectors. Add a custom connector with the address.
- **Claude Code:**

  ```bash
  claude mcp add --transport http --scope user subkit https://<your-engine>/mcp
  ```

  Then run `/mcp` in Claude Code and select `subkit` to sign in.
- **ChatGPT and Cursor:** the client's MCP or connector settings.

Menu names change between client versions. If a step looks different, follow your client's guide for remote MCP servers.

### Connect with an API key

1. In the Cockpit, open **API access** and create a key. The **Run** preset fits most clients.
2. Store the key in an environment variable, not in a file you share:

   ```bash
   export SUBKIT_API_KEY=<your-key>
   ```

3. Register the server in your client with the matching command.

Claude Code:

```bash
claude mcp add --transport http --scope user subkit https://<your-engine>/mcp --header "Authorization: Bearer ${SUBKIT_API_KEY}"
```

Codex:

```bash
codex mcp add subkit --url https://<your-engine>/mcp --bearer-token-env-var SUBKIT_API_KEY
```

Other clients send the header `Authorization: Bearer <your-key>` with every request.

If your client can only start local MCP servers, run `subkit mcp` on the signed-in machine. Its default mode offers five local tools: a connection check and four tools for conversations with SubKit. Your client reaches workflows, connectors and knowledge through your engine's `/mcp` address.

Use `subkit mcp --engine-tools` when that client needs the active engine's full MCP catalog over stdio. It is a direct bridge to the signed-in profile's `/mcp` address, so it has the same permissions and tools as that profile. Keep the command running while the client is connected.

A key without an MCP scope connects in **Read** mode.
If the client should also build, add `mcp:authoring` to `--scopes` when you create the key with `subkit apikeys create`.

### Check the connection

1. Check that the engine answers:

   ```bash
   curl https://<your-engine>/.well-known/oauth-protected-resource
   ```

   The answer names the MCP address and the scopes it offers:

   ```json
   {
     "resource": "https://<your-engine>/mcp",
     "authorization_servers": ["https://<your-engine>"],
     "scopes_supported": ["mcp:read", "mcp:authoring", "mcp:admin", "metrics:read"]
   }
   ```

2. In your client, ask: "Call the SubKit tool whoami." The answer names your account, your workspace and your scopes.
3. Ask: "Find a workflow in SubKit." The client calls `find_workflow` and lists what it finds.

If all three work, the client is connected.

### What the client may do

A scope is the level you give the client when it connects. It decides which tools the client sees at all.
Your role still limits every single call. A scope never gives the client more than you may do yourself.

| On the access page | Scope | The client can |
| --- | --- | --- |
| **Read** | `mcp:read` | Read workflows, runs, connectors, knowledge and tasks, run saved workflows and stop their runs, and start, stop, pause and resume tasks. |
| **Authoring** | `mcp:authoring` | Additionally build workflows and connectors in a guided conversation, and create and change tasks. |
| **Administration** | `mcp:admin` | Additionally create, change and delete things in the workspace. |
| **Operational counters** | `metrics:read` | Read the operational counters, nothing else. |

- The access page only offers what your role allows.
- A key with `*` does not include authoring. That takes a deliberate `mcp:authoring`.
- An engine with `mcp.read_only` hides every write tool, even with `mcp:admin`.

### Read, run, write

- **Lookups** run right away. Full connector reads also follow Egress below. Examples: `find_workflow`, `get_execution`, `search_knowledge`.
- **Runs** start a saved workflow, for example with `run_workflow` or a `wf_<slug>` tool.
  A short run answers right away. A long run answers with an `execution_id` that the client follows with `get_execution`.
- **Writes** change something: send an email, change data, change the workspace.
- **Packages** move your workspace's own resources to another engine with `export_tenant_package`, `preview_package_import` and `apply_package_import`.
  They ask for confirmation first. An import only creates drafts and proposals.

Writing always needs a person, in two places:

- **Writes inside a workflow:** A workflow writes for real only after a person approves it in the Cockpit. Without approval the run is a dry run: writes are held back and nothing is sent.
  A new version needs no new approval as long as it touches no more systems, addresses or write permissions than the approved one. If it reaches further, SubKit asks again and names the difference. Over MCP, `needs_confirm` then carries `authority_change` with the version, the environment and each added system, address or write in `growth`; the approval page lists the same additions and shows each new address in full, next to the name of its connection, without credentials or query values.
  In chat with **Ask before writing** on, SubKit asks before every write unless there is an approval that covers exactly this run: the same version, the same environment, still valid and with unchanged effects. A run that passes on data from an earlier run always asks, and so does a conversation you told to confirm every start.
- **Write tools in the client:** A write tool pauses and returns a link.
  Open it, sign in, check what will happen, and select **Allow once** or **Decline**.
  Only then can the client finish the call with `confirm_tool_call`.

The AI cannot approve or allow anything itself. The link alone allows nothing either.

### Full connector responses to external clients (Egress)

**Egress** means full connector data leaving SubKit for an MCP client or an API-key caller. A `call_connector` read with `response_mode: "full"` follows both its Read rule and its Egress rule. Both must allow the call for it to return data without a question. `shape` and `sample` do not release full values.

Egress defaults to **Ask** in every workspace, including existing workspaces and connectors that have not been adopted into operational rules. An administrator changes it under **Settings → Team & costs → Rules**, at workspace, driver, connector or action level. The most specific matching Egress row wins; an operational Allow does not override Egress Ask. Changes are audited.

A full read in a Cockpit conversation or a task run follows Read, independently of Egress. The **Allow changes to SubKit from AI clients without asking** switch does not cover connector reads. Workflow version confirmation and revocation, **Ask before writing**, inline credentials and the execution-data transfer guard keep their own checks.

When Egress asks, `needs_confirm` includes `reason` with `class: "egress"`, `rule_id`, `scope` and `change_url`. Open `change_url` to find the deciding row in Rules. A rule-based skip records `tool_policy.confirmation_skipped` with the class, rule ID and actor. To revoke an Egress Allow, change or remove its row and check the inherited state; the next call uses the resulting rule.

### Files and large documents in connector responses

A connector response can carry a file: a PDF download, or an attachment that a JSON API such as Gmail returns as a base64 string. With `response_mode: "full"`, SubKit stores each file once in Files and puts a handle in the response instead of the bytes. The handle names `$file`, `filename`, `content_type`, `size_bytes` and `sha256`; the result also lists the files under `files`. The size of the attachment does not matter for this; the response limit `connectors.http.max_response_bytes` (100 MB by default) still protects the engine's memory.

Read the text with `read_file`. It extracts the text of PDF, Word, PowerPoint and Excel files and returns it in parts: pass `offset` (or a PDF `page`) and continue with `next_offset` until it is `null`. Text extraction reads files up to 32 MB; for larger files the error names the size and points to `download_file`. `read_file` needs the `file:read` permission and follows Egress: a file from a connector response follows that connector’s Egress rule, any other file the workspace Egress rule.

For the original file, call `download_file` with the `$file` reference: for a scanned PDF without a text layer (`file_no_text_layer`), an image (`file_not_text`) or a file over 32 MB. It returns a `download_url` that works without signing in for 10 minutes, so your AI client or a person can fetch the bytes once. `download_file` needs `file:read` and follows the same Egress rule as `read_file`. The link stops working when it expires, when the file is replaced, flagged by the malware scan or deleted, or when the account that created it is disabled. Creating the link records `file.download_link_created`; each download records `file.downloaded` with the same `link_id`. SubKit builds the link from its public address (`server.public_base_url`); without one, `download_file` answers `download_link_unavailable`.

The `file://{id}` resource runs the same checks as `read_file`. It sends a file up to 8 MB when Egress allows it; when Egress asks, or for a larger file, it refuses and points to `download_file`.

`shape` and `sample` store nothing. They describe a file under `binary_content` (type and size) and tell you to repeat the call with `response_mode: "full"`, so the Egress rule still decides whether the content may leave SubKit.

### Tasks from an AI client

A task is a goal with limits that SubKit works towards on its own. The chapter “Hand over a goal as a task” explains it. From an AI client you reach tasks with these tools:

| Tool | What it does | Level |
| --- | --- | --- |
| `list_tasks`, `find_task`, `get_task` | List, search and read the tasks you may see. | **Read** |
| `get_task_run` | Read the state of one run. | **Read** |
| `run_task` | Start a run now, as you. The call returns the run and does not wait for the result. | **Read** |
| `abort_task_run` | Stop a run that is running, waiting or sleeping. | **Read** |
| `pause_task`, `resume_task` | Pause a task and resume it later. While it is paused, no run starts and a running run sleeps. The standing permission stays as it is. | **Read** |
| `save_task` | Create a task or change one. It only stores the task and starts nothing. | **Authoring** |

You see your own tasks. With the Admin role you see all of them. `get_attention` also lists tasks that wait for you.

What a client cannot do:

- **Give the standing permission.** A task that should start on its own needs a person signed in to the Cockpit in the browser.
- **Answer the questions of a run.** A run works in its own conversation in the Cockpit. Every task result carries `cockpit_path`, the address of the task there.
- **Confirm a result or send it back.** Only a person does that, signed in to the Cockpit in the browser.
- **Create or change tasks without Authoring.** Without `mcp:authoring`, `save_task` answers `authoring_scope_required`.

`abort_execution` stops the run of a workflow. Steps that already ran are not undone. Whether these tools ask first follows **How often SubKit asks**; see “When SubKit asks”.

A run that a client starts has the same limits as every run: it uses only what is bound to the task, and anything that writes asks a person first, unless a valid approval of a bound workflow covers it.

### Use an MCP server as a connector

The other direction: an MCP server your team already uses becomes a connector in SubKit. Workflows and the chat then call its tools.
Each tool asks before it runs, unless the operator has enabled it individually. Only someone allowed to change the connector can do that; a normal edit of the connector does not change this list.
`subkit connectors mcp-inspect <id>` shows which tools the server actually offers. In the chat or from your AI client, ask for the tools of the connector; SubKit reads them with `inspect_mcp_connector`. If the server needs OAuth client credentials, follow "External MCP OAuth credentials".

If the connection breaks after a connector tool started a change, SubKit does not send that write a second time automatically. The run reports that the outcome may be unclear. Check the target before you retry it yourself.

### If something does not work

The engine returns these messages in English; they are quoted verbatim here.

| What you see | What to do |
| --- | --- |
| `401` with `missing_or_invalid_credentials` | Sign in again, or check the key and the `Authorization` header. |
| Sign-in ends with `access_denied` | Your role has no MCP permission. Ask an administrator for a role with MCP access. |
| `403` "Forbidden: invalid Origin header" | The request came from a foreign web page. Connect from the client, not from a web page, and use the engine's own address. |
| `403` `product_caller_forbidden` | The token belongs to an app user and has no MCP access. Use a person's sign-in or key. |
| `400` "Unsupported protocol version" | The client speaks an MCP version the engine does not know. Update the client. |
| `404` "Session not found" | The session expired, for example after an engine restart. Reconnect the server in the client. |
| Authoring tools are missing | The access has no `mcp:authoring`. Sign in again and check **Authoring**, or author with the subkit CLI. |
| New tools are missing after an update | claude.ai keeps its old tool list. Remove the connector and add it again. |
