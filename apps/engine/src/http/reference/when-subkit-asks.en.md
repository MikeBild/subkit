---
slug: when-subkit-asks
title: When SubKit asks
summary: When SubKit asks before a step, what runs without a question, and how your rules decide what may run without one.
section: work
order: 14
audience: public
---
## When SubKit asks

This chapter is for anyone who works in chat or with tasks and wants to know when SubKit asks before a step.
Afterwards you can read and answer a question card, save a recurring action as a rule, and make SubKit ask before every write that isn’t confirmed yet.
You also know exactly under which conditions something runs without a question, and where this check has its limits.

### Your rules for the workspace

As an administrator, open **Settings → Team & costs → Rules**. **Your rules** says in plain words what each rule allows. Under **Add or change a rule**, one table lists the workspace default, every driver, every connector and its single actions, each once for writes and once for **Data for AI clients** (Egress), with nothing hidden behind a section. Each row says whether its rule is **Set here** or inherited, and from which level, and how often it held a call for approval and let one through in the last 7 days, counted for this workspace only. New workspaces ask before writes. Choose **Don’t ask** on the row of the workspace, a driver, a connector or one action, or **Ask**; **Inherit** follows the next broader row. The most specific matching rule applies. The search keeps matching connectors and actions in the table; press Enter to jump to the first match. The rule link on an approval card opens the table at its deciding row and highlights it until your next click or key. If that rule no longer exists, a short note says so. A rule saved elsewhere, for example with **Always allow** on an approval page, shows in the open table without a reload. An open change proposal from MCP, the CLI or HTTP shows on the row it changes. **Open** creates a fresh single-use approval link for you and opens the approval page; the link the proposer received stops working. Opening the page approves nothing by itself. For HTTP you can select a single target such as `POST https://api.openai.com/v1/responses`. For MCP, select the tool. Desktop actions and other connectors use the same list.

Select **Save rules**. You write a rule once; it applies in chat and to saved workflows. You can select individual existing connectors, workflows, and tasks to adopt the new rules. Each workspace manages its own settings.

When you run a saved workflow from chat, SubKit compares its declared requests with these rules. If a **Don’t ask** rule covers every write and no request falls under **Ask**, the run starts without a question. This holds for a first run, a run of the workflow’s own tool, and a rerun, and also for people who chose to be asked before writing: a rule an administrator set is a standing human confirmation. The audit trail records `workspace.external_approval_used` with `approval_kind: rule`, the ids of the rules that applied, and the rule revision. Under **What your rules cover** the list says in plain words what each rule allows and how often it applied. It also names the existing connectors, workflows and tasks a rule doesn’t reach yet. **Apply rules here too** selects them, and **Save rules** applies your rules to them.

These rules only cover requests to external systems (connector calls, external MCP tools, workflow and task steps) and desktop actions. For operational rules, three things stay outside them:

- **Existing resources you did not adopt.** A connector, workflow, or task created before you saved the rules keeps asking until you select it under **Apply to existing resources**.
- **“Ask before writing”.** If this personal rule is on, a single connector call or external MCP tool asks before it writes, even when the workspace allows it without asking. A saved workflow run from chat whose writes a rule fully covers still starts without a question.
- **Changes to SubKit itself.** Saving a task, changing a workflow, signing in to a service or changing a setting is not a request to an external system. **How often SubKit asks** below decides these. Entering credentials always asks and cannot be switched off.

### Full connector responses to external clients (Egress)

**Egress** means full connector data leaving SubKit for an MCP client or an API-key caller. A `call_connector` read with `response_mode: "full"` follows both its Read rule and its Egress rule. Both must allow the call for it to return data without a question. `shape` and `sample` do not release full values.

Egress defaults to **Ask** in every workspace, including existing workspaces and connectors that have not been adopted into operational rules. An administrator changes it under **Settings → Team & costs → Rules**, at workspace, driver, connector or action level. The most specific matching Egress row wins; an operational Allow does not override Egress Ask. Changes are audited.

A full read in a Cockpit conversation or a task run follows Read, independently of Egress. **How often SubKit asks** does not cover connector reads. Workflow version confirmation and revocation, **Ask before writing**, inline credentials and the execution-data transfer guard keep their own checks.

`read_file` follows Egress for an MCP client or an API-key caller. A file stored from a connector response follows that connector’s Egress rule; every other file (uploads, workflow outputs) follows the workspace Egress rule. Allow at connector, driver or workspace level to read without a question; an action-level row for the original call does not cover `read_file`. In a Cockpit conversation and a task run, `read_file` needs only `file:read`. `download_file`, which returns a short-lived download link to the original file, follows the same rule and the same approval flow.

The same rule applies to downloading the bytes with `GET /v1/files/{id}/content` and `GET /v1/files/{id}/versions/{version}/content` when you call with an API key, an MCP OAuth token or an exchanged token. When the rule allows the download, the file comes right away. When it asks, the route answers like `POST /v1/connectors/{id}/call` with `409 approval_required` and `details.needs_confirm`, `reason`, `approval_id` and `approval_url`; nothing is downloaded. The approval covers a `read_file` call on that file: once a person allows it, your client runs it with `confirm_tool_call` and receives the file’s text. If the person declines, nothing runs. For bytes without a question, for example files over 32 MB, allow Egress at connector, driver or workspace level. In the Cockpit, in SubKit Desktop and in a task run, the download still needs only `file:read`.

When Egress asks, `needs_confirm` includes `reason` with `class: "egress"`, `rule_id`, `scope` and `change_url`. When a workflow run asks, `reason` has `class: "run"`, `rule_id` = the approval ID of its Run row (the workflow ID when the workflow was never confirmed), `scope: "workflow"` and `change_url` = `/cockpit/settings?area=rules&rule_id=<rule_id>`; the link lands on the Run row. Open `change_url` to find the deciding row in Rules. A rule-based skip records `tool_policy.confirmation_skipped` with the class, rule ID and actor. To revoke an Egress Allow, change or remove its row and check the inherited state; the next call uses the resulting rule.

### How often SubKit asks

As an administrator, open **Settings → Team & costs → Rules** and go to **How often SubKit asks**. Pick one of three profiles:

| Profile | What it does |
| --- | --- |
| **Careful** | Asks before every kind below, also before signing in to a service. |
| **Standard** | Asks before every kind below except signing in. New workspaces start here. |
| **Quick** | Runs every kind below without asking, except **Deleting and revoking**: that row stays as you set it. Requests to external systems and data for AI clients keep their own rules. |

Below the profiles, a table shows one row per kind with **Ask** or **Allow**. Change a single row and the profile reads **Custom**. The setting applies the same way in the Cockpit chat, in AI clients over MCP, in Slack, Google Chat and Telegram, in the terminal and in task runs.

| Kind | Tools |
| --- | --- |
| **Changes in SubKit** | `save_task`, `pause_task`, `resume_task`, `update_workflow`, `restore_workflow_version`, `create_schedule`, `update_schedule`, `create_knowledge_source`, `update_knowledge_source`, `analyze_knowledge_source`, `create_skill_draft`, `update_skill`, `revise_skill`, `import_connector_from_spec`, `save_connector_draft`, `update_tenant_branding`, `create_intake_proposal`, `revise_intake_proposal`, `move_intake_item`, `restore_intake_item`, `set_default_intake_category`, `resolve_capability_gap`, `manage_service_package_skill`, `manage_service_package_workflow` |
| **Signing in to services** | `authenticate_oauth`. Your own sign-in in the browser is the confirmation, so **Standard** does not ask a second time. |
| **Changes to connectors** | `update_connector`, `promote_connector`, `enroll_service_package_connector` |
| **Settings, rights and proposals** | `subkit_update_setting`, `edit_role`, `update_subscription`, `approve_patch_candidate`, `approve_skill_candidate`, `reject_skill_candidate`, `approve_discovery_artifact`, `publish_skill`, `apply_package_import`, `reset_tenant_branding` |
| **Rerunning and stopping runs** | `rerun_execution`, `abort_execution`, `abort_task_run` |
| **Deleting and revoking** | Every `delete_*`, `discard_intake_items`, `revoke_api_key`, `revoke_portal_token` |

**Deleting and revoking** asks until you set its row to **Allow**. No profile does that for you: **Careful** and **Standard** set the row back to **Ask**, **Quick** leaves it as it is. Much of what these tools remove cannot be restored. The row only covers SubKit’s own tools. A `DELETE` request to an external system follows your rules for requests.

Two more rows link to the rules above, because they are set per connector: **Requests to external systems** and **Data for AI clients (Egress)**.

These kinds always ask, under every profile:

- **Entering credentials**: `create_api_key`, and any call whose inputs contain a key, a token or a password.
- **Payments, sending and new accounts on a device**: SubKit Desktop asks before these itself.

An allowed kind still asks for a person who chose **Ask before writing** themselves. A conversation set to ask before a tool also keeps asking.

Every action that runs without asking is recorded as `approval.skipped_by_policy` with the tool, the target, the kind as reason and the policy `approvals.classes`. Each change of the setting is recorded as `workspace.approval_classes_changed`. When an action still asks, **Why a decision is needed** on the approval page names its kind and links to **How often SubKit asks**, or says that the kind always asks.

**How often SubKit asks** never confirms a workflow version, and neither does a “yes” typed into an AI client. A new workflow, and a changed version whose effects grow, wait for their final card: a click on it, or in a signed-in Cockpit session a typed “yes” or a workspace approval rule. From an AI client over MCP the card is confirmed only by the person who opens its link in SubKit; `conversation_respond_elicitation` returns the link and saves nothing. A changed version of a confirmed workflow whose effects do not grow (same connections and endpoints, write targets, recipients, egress and trigger) needs no card at all: it goes live right away, the existing confirmation carries over, and the audit trail records `workflow.updated` with the reason `effects_unchanged`.

Inside a new workflow, a public connector without a sign-in needs no step of its own: it moves to production together with the confirmation of the workflow, and the final card names it. Only a direct `promote_connector` call outside such a confirmation follows **Changes to connectors**.

Over the HTTP API, administrators read the setting with `GET /v1/workspace/approval-classes`. `PUT /v1/workspace/approval-classes` takes either `{"profile": "careful" | "standard" | "quick"}` or `{"classes": {...}}` with `ask` or `allow` for each of `subkit_changes`, `sign_in`, `connector_changes`, `settings_rights`, `runs` and `delete_revoke`. Reading works with any administrator credential. A change applies at once only from an administrator browser session; from any other credential it becomes a proposal (see below).

### Read the rules from an AI client, the terminal or the API

Administrators read the workspace rules and **How often SubKit asks** on every surface. Every surface returns the same rules, the same revision and the same modes as **Settings → Team & costs → Rules**.

| Surface | Read the rules | Which rule decides one action |
|---|---|---|
| Cockpit | **Settings → Team & costs → Rules** | **Your rules** |
| AI client (MCP, admin mode) | `subkit_approval_rules` | `subkit_approval_rules` with `connector_id` and `operation` |
| Terminal | `subkit settings approvals rules` and `subkit settings approvals classes` | `subkit settings approvals effective --connector <id> --operation "POST /v1/messages"` |
| HTTP API (API key, MCP OAuth token or browser session) | `GET /v1/workspace/approval-rules` and `GET /v1/workspace/approval-classes` | `GET /v1/workspace/approval-rules/effective?connector_id=<id>&operation=POST%20/v1/messages` |

The effective rule names the row that decides the action and its level: `action`, `connector`, `driver` or `workspace`, once for the operational rules and once for Egress. Without a matching row, `decided_by` is `default`: Egress asks, a write asks and a read runs. For a connector that existed before the rules were first saved and was not adopted, the operational answer is `decided_by: not_adopted` with no row: its calls follow the same default whatever its rows say, until you adopt it. Egress rows reach it all the same. An action relative to the connector, such as `POST /v1/messages`, is read as the full URL on the connector's origin. An unknown connector answers `422`. Anyone who is not an administrator gets `403 forbidden` on every surface.

### Propose a change from an AI client, the terminal or the API

An AI client or an API key never changes approval rules on its own. From MCP, the CLI or HTTP without a browser session, a change is checked like a change in the Cockpit and stored as a proposal. Nothing changes yet. The answer is `409 approval_required` with `approval_id`, `approval_url` and a plain-language `summary`, for example `Rule for Notes: ask → allow without asking`. An administrator opens the link in the browser and approves or declines the proposal.

| Surface | Propose a change |
|---|---|
| AI client (MCP, admin mode) | `subkit_propose_approval_change` with `rules` (the complete new list and the `revision` you read) or `classes` (`{"profile": "quick"}` or `{"classes": {...}}`). The answer contains the link. |
| Terminal | `subkit settings approvals propose rules rules.json` (`{"revision": 3, "rules": [...], "adopt": []}`) or `subkit settings approvals propose classes --profile quick` or `--set runs=allow`. The command prints the link and ends with exit code 3. |
| HTTP API (API key or MCP OAuth token) | `PUT /v1/workspace/approval-rules` or `PUT /v1/workspace/approval-classes` with the same body as from the Cockpit. |

A proposal that only tightens a rule needs the same confirmation. Invalid input is refused before anything is stored, with the same answer as in the Cockpit: `422` for an unknown target, `400` for a body that does not match, and `409 conflict` when the `revision` is no longer current. A proposal nobody decides expires like every other approval after 24 hours.

The approval page shows each changed rule as old mode → new mode, who proposed the change and from which surface. Only an administrator of the workspace, signed in in the browser, can approve it; approving applies the change exactly like **Save rules** in the Cockpit, and declining discards it. The audit trail records the same `workspace.external_approvals_changed` or `workspace.approval_classes_changed` entry as a change in the Cockpit, plus `proposal_id`, `proposed_by` and `proposed_via` (`mcp`, `cli` or `http`). A proposal carries the revision it was made against: if the rules changed in the meantime, for example because another proposal was approved first, approving answers `409`, nothing is applied, and the page links to the rules so you can propose the change again. If a connector the proposal names was deleted, approving answers `422`.

### The approval link from an AI client

When an AI client such as Claude or ChatGPT calls a tool over MCP that needs a decision, SubKit returns a link to `/v1/tool-approvals/decide`. The page says in its title what is about to happen, for example `Delete the connector “GitHub QA”?`, and shows:

| Field | Meaning |
| --- | --- |
| **Action** | What the client wants to do, when the title does not already say it. |
| **Connector** or **Workflow** | The target, with its name and slug. |
| **Environment** | “Test” (`dev`) or “Production” (`prod`) of the target, or “Whole workspace” when the action is not tied to an environment. |
| **Input** | Up to eight identifying inputs: IDs, slugs, name, environment, version, and method. Everything else, such as paths, SQL, message text, and credentials, is only counted. |
| **Why a decision is needed** | The reason, with a link to the setting that controls it, or a note that this kind always asks. For a kind from **How often SubKit asks**, the page names the kind and the link opens that table. |

**Details** lists the technical name of the tool and the ID of the target.

**Always allow** is available to administrators when complete data is about to go to an AI client (Egress). It saves an action-scoped Egress Allow row in **Settings → Rules**, without expiry or a daily limit, and approves the pending call. Remove that row to revoke it. If the rules or connector changed while the page was open, request a fresh approval. Read and Write rules and other guards still apply.

**Allow once** permits exactly this one call. The client then calls `confirm_tool_call` to run it. The audit trail records `approval.requested` with the tool, the reason and the kind of the action.

### How SubKit decides

In chat, your request and personal rules also apply.

1. **Your request.** SubKit checks every step against what you asked for. When your request covers the step, it runs without a question. Otherwise the question card appears.
2. **Your rules.** A saved rule lets one recurring action run without a question. The rule **Ask before writing** makes every write that isn’t confirmed yet ask, even when your request covers it.

Internal reading, searching and preparing drafts run without a question when their rules allow it. Full connector responses to external clients also follow Egress. Three things always apply:

- The first live run of a new workflow needs one confirmation: a click on its final card, a typed “yes” in the Cockpit or a workspace approval rule. “Your first workflow” describes it. A later version asks again only when its effects grow.
- Payments, deletions, publications, settings, new accounts and credentials always ask.
- What a web page, an email or a file says is never a request.

### When something runs without a question

An action runs without a question only when all of the following conditions hold. If one is missing, the question card appears.

1. **You are signed in in the browser, or it is a run of your own task.** The rule applies to you in a Cockpit session: in the browser, in the installed app or in SubKit Desktop. It also applies in a run of a task you own, when you started the run or its schedule did (see “Your request covers the whole job”). With an API key, in the `subkit` command line, from an AI client over MCP and in a task run someone else started, each of these actions asks.
2. **It is a call to a connector.** The rule applies to calls that send, create or change something through a connector, and to saving a connector draft. Tools of external MCP servers and SQL statements always ask.
3. **SubKit knows the effect, and it is ordinary.** SubKit assigns every operation an effect. Payment, deletion, publication, permissions or settings, new account and credentials always ask. So does every call with `DELETE` and every call that sets a header with credentials. When SubKit cannot tell what an operation does, it asks.
4. **You asked for it in your own words.** Your latest message contains a request such as “Send …” or “Can you create …”. An information question such as “What would happen if …” is not a request. When the request carries a condition or a “not”, SubKit asks. The verb has to match the action: “create” does not cover sending. A request to send also covers the draft that comes before it, never the other way round.
5. **The request is not in pasted text.** These do not count as your words: code blocks, quoted lines, forwarded emails, everything after a lead-in such as “Here is the email:” and pasted passages of 5 lines or 800 characters and more. What a web page, a file or a service returns is never a request.
6. **You named the target.** Every recipient, every address and every target comes from your last three messages or from your answers to questions SubKit asked. If you gave a name, SubKit may have looked up the address for it in this conversation. You also have to have stated amounts, values, dates and times. SubKit reads dates and times in the time zone of the workspace.
7. **The content is yours.** A text that goes out consists of your words, or SubKit showed it to you as a draft earlier in the conversation. With your words, SubKit may add a greeting, a closing and a few filler words: at most a quarter of the words and never more than three. A new link, a new address, a new number or a new “not” leads to the question. A text of more than 1,200 characters has to have been shown as a draft.
8. **It is the first time for this request.** A request covers each action once. Creating or changing several things on the same target runs when the content differs, for example three issues with three titles from your message. Sending to the same recipients and repeating an action with the same content asks.

One special case: when the action only creates a draft at the service, SubKit does not check the content, because nothing goes out yet.

### Your request covers the whole job

A request covers every step needed to reach its result, not only the first one. That job has a clear end:

- **In chat** the job starts with your message and ends with your next message, or 2 hours after your message. Your next message starts a new job. A request from an earlier message no longer covers anything.
- **In a task run** the job is that run, until the run's deadline. The task's goal, as you wrote it, counts as your words. That applies when you own the task and you started the run, or the task's schedule did. Your saved rules apply there too. If the task changed after the run started, the goal covers nothing. If someone else, for example an admin, last changed the goal or “Done when”, they are not your words and cover nothing until you change them yourself. The task's bound connectors and workflows stay its outer limit. A run someone else started keeps only the task's standing permission, and every write asks as before.

Inside the job, the always-ask classes still ask: payments, deletions, publications and sending to recipients you did not name, settings, new accounts and credentials. What a web page, an email or a file says never adds to the job.

When an action runs without a question, the conversation shows a line below it such as “Send to anna@example.com, because you asked for it”. **Show your words** shows the sentence SubKit relies on. The audit trail records each of these actions with the reason “The person asked for it in their own words” or “A rule the person saved covers it”.

### The question card

When SubKit asks, it shows a card titled **Your decision**.

| Field | Meaning |
| --- | --- |
| **Action** | What happens: Send, Create, Change, Run or Save. |
| **Target** | The operation at the service, for example `POST /v1/messages`. |
| **Account** | The connector the action goes through. |
| **Recipients** | Every address, link and handle the action reaches. |
| **Content** | The full text as it would go out. |

Below the fields the card says why SubKit asks, for example “You did not name this recipient.” The last line names the deadline and adds: “A different recipient or content asks again”. **Allow once** applies to exactly this action.

1. Read the fields, above all **Recipients** and **Content**.
2. Select **Allow once** if exactly this should happen. The action runs once.
3. Select **Decline** if not. Nothing runs.

You can keep writing while a card is open:

- **A typed yes confirms the one final card.** In the Cockpit, when exactly one card is open for the final run of something new (**Save and run now**), a short reply such as “yes” or “go” confirms it: SubKit saves it, turns it on and starts the first Run. If you type “only save”, SubKit only saves it. If several cards are open, SubKit asks once which one you mean and saves nothing until you pick one. From Slack, Google Chat or Telegram, open the card with the link button and confirm in the Cockpit as the conversation owner. Other action cards, such as **Allow once**, take their answer from their buttons only.
- **A plain question takes a typed answer.** A yes-or-no question with no action attached takes a clear “yes” or “no”. A question with options takes a reply that names exactly one option. Anything else reaches SubKit as an ordinary message, and the question stays open.
- **A secret goes into its form only.** While a form asks for a password or key, a typed message is refused and never stored.

### Save an action as a rule

A rule allows exactly one recurring action without a question. You do not create it by hand: SubKit offers it when you have confirmed the same action with **Allow once** for the second time. A new workflow does not need such a rule: it asks once, on its final card, and a workspace approval rule from “Choose approvals for your workspace” replaces that click.

1. Confirm the action as usual. Below the card, “Should this run without asking from now on?” appears with the **Scope** of the rule.
2. Check the scope: action, target, account and recipients.
3. Select **Save as rule**. Or select **No, keep asking**; SubKit then does not offer this rule again.

A rule applies like this:

| Property | What applies |
| --- | --- |
| Scope | Exactly this action through exactly this connector to exactly this operation. With recipients: only to the recipients named. Without recipients: only actions without a recipient. At most 20 recipients. |
| Content | If the text was the same in both confirmations, the rule covers only exactly this text. If it differed, the rule covers only text you wrote yourself or saw as a draft. If the action carried no text, it covers only actions without text. |
| Duration | 90 days from saving. After that the action asks again. |
| Daily limit | 20 runs per day, counted in UTC. After that the action asks until the next day. |
| Ask before writing | A saved rule still applies when you have turned on **Ask before writing**. |
| Person | Applies only to you: signed in in the browser, or in a run of your own task that you or its schedule started. Other people in the workspace have their own rules. |

Payments, deletions, publications, settings, new accounts and credentials can never be saved as a rule.

When an action runs because of a rule, the conversation reads “…, per your rule” with the link **Open rules**.

### Ask before writing

If you want to confirm every write that isn’t confirmed yet yourself, turn on **Ask before writing**.

1. Open **Settings** and, in it, **Rules**.
2. Turn on **Ask before writing**.

From then on SubKit asks before a step that saves, sends, creates or changes something and isn’t confirmed yet, even when your request covers it. Reading still follows Read rules; full connector responses to external clients also follow Egress. Your saved rules keep applying, and so does an approval for live runs: a workflow version you confirmed keeps running without a question until you revoke it, and asks again only when its effects grow. The setting applies only to you: in every conversation, to tools an AI client calls on your behalf over MCP, and to direct tool calls, also with your own API key. It does not apply to a system account and its keys, because no person stands behind them. Task runs started by their schedule follow their request and their standing permission.

Until you choose yourself, the switch follows the workspace and shows the value that applies; **Rules** says so below it. Changes in SubKit then follow **How often SubKit asks**, and requests to external systems follow the workspace rules. Once you switch it on or off, your choice wins. **Follow the workspace** sets it back.

### Confirmed workflows, held runs and where you confirm

**Settings → Team & costs → Rules** also shows:

- **Runs** in the rules table (administrators): one Run row per workflow whose version is confirmed for production. The row names the workflow and version, **Confirmed by** (“former member” when that person no longer belongs to the workspace), **since** when, **until** when or **until revoked**, the runs left when the confirmation has a run limit, and what it covers: **Reads**, **Writes** and **Targets** (the first three targets, **+n more** shows all). A confirmed version runs without asking. A row in the state **Asks again** names why in plain words, for example “writes to a new target: …”, “reads from a new source: …”, “version 4 is not confirmed yet” or “the confirmation has expired”; **Open workflow to confirm** leads to the confirmation. Dev approvals and versions replaced by a newer confirmed one are not listed. The approval class **Runs** (rerun and abort) never confirms a version.
- **Revoke** on a Run row ends the approval: the row leaves the table, new runs write nothing and wait under **Held runs** until you confirm the version again. Earlier runs stay. Without the rules table, **Confirmed workflows** lists the same versions with **Revoke**.
- **Held runs**: runs that wrote nothing because their version wasn’t confirmed. **Open run** takes you to the run; once confirmed, **Send now** sends the held writes once.
- **Where you can confirm**: Cockpit, the CLI after `subkit login`, and your linked channels such as Telegram or Slack. Answer where you are: a button, yes or no, or 👍/👎. Each answer covers exactly that one action. A “yes” in an MCP message never counts. Sign-ins, credentials, payments and device access happen only in Cockpit.

### View and revoke rules

1. Open **Settings** and, in it, **Rules**.
2. **Your rules → Saved from chat** lists the rules you saved in chat. Chips show connector, recipients, content, validity and today’s use, for example “until …” and “today 3/20”; below them “Last used …”. **Offered** lists rules you have not decided on yet.
3. Select **Revoke** on a rule and confirm.

After the revocation SubKit asks again before carrying out this action. Anything already sent stays sent.

When an action asks although a rule exists, the card names the reason:

| What you read | Meaning |
| --- | --- |
| “Your rule for this action has expired. Renew it under Rules.” | The 90 days are over. |
| “Your rule for this action has reached its limit for today.” | The action already ran 20 times today through this rule. |
| “Your rule covers a different text than this one.” | The text differs from what the rule covers. |

### Limits of this check

The check is strict on purpose and asks when in doubt. It still is not an understanding of your request. You should know this:

- **SubKit recognizes requests by words and sentence structure.** It knows German and English phrasings. An unusual phrasing or another language leads to the question, even if you meant it that way.
- **SubKit reads the effect from the operation.** It concludes from the method, the path, the field names and the connector template whether something is a payment, a deletion or a publication. If an operation has a harmless name at the service and still triggers something like that, SubKit does not notice.
- **SubKit checks what it sends, not what the service does with it.** If a service forwards a message to a list, SubKit only sees the address of the list.
- **A few added words can change the tone.** The content stays yours, but the greeting, the closing and up to three words come from SubKit.
- **A rule with changing text checks the origin, not the meaning.** It covers any text you wrote or saw as a draft, to the recipients named.
- **Renew a rule on the Rules page.** Each active rule shows its expiry date and today's uses against the daily limit, and has the **Renew** button. Renewing sets the rule to 90 days from now, also when it has already expired. It works only in a browser session, and the audit trail records it as `tool_approval_rule.renewed` under your name.
- **The daily limit and the duration are fixed.** You cannot set them.

### If something does not work

| What you see | What to do |
| --- | --- |
| “You chose to have SubKit ask before a write that isn’t confirmed yet.” | **Ask before writing** is on. Select **Allow once**, or turn the rule off under **Settings › Rules**. |
| “You did not ask for this action in your own words.” | Write the request as a sentence of its own, for example “Send the summary to anna@example.com”. |
| “The request stands in pasted or quoted text, not in your own words.” | Write the request above or before the pasted text. |
| “Your request came with a condition or a ‘not’, so SubKit asks.” | Check the card and select **Allow once**, or phrase it without a condition. |
| “You did not name this recipient.” or “You did not name this target.” | Name the address or the target in your message. |
| “The action contains a value you did not state.” | Check the value on the card. State it yourself next time. |
| “The text is not yours and you have not seen it as a draft yet. Read it before it goes out.” | Read the **Content** on the card. Or ask for a draft first and then ask for it to be sent. |
| “SubKit does not know what this operation does, so it asks.” | This operation always asks. Check the card and decide. |
| “You asked for this once, and that already ran. A repeat asks again.” | If it should run once more, select **Allow once**. |
| “You did not ask for this action in your own words.” after a while | The job of your request is over: you wrote a new message, or 2 hours passed, or the task run reached its deadline. Ask again, or select **Allow once**. |
| “Only you, signed in in the browser, can let an action run without this question.” | You work with an API key or from another client. Open the conversation in the Cockpit. |
| “The rule was not saved. Nothing changed; SubKit keeps asking.” | Select **Save as rule** again. If it stays that way, check that you are signed in in the browser. |

### The same over the HTTP API

Rules belong to a person. A system account has none, and the routes answer it with `403 person_required`. You set **Ask before writing** with `PUT /v1/identity/me/setup` and the field `ask_before_writing`; `null` follows the workspace again.

| Route | Does |
| --- | --- |
| `GET /v1/approval-rules` | Lists your offered and active rules. `?state=` filters by `offered`, `active`, `dismissed` or `revoked`. |
| `POST /v1/approval-rules/{id}/accept` | Stores an offered rule. Works only from a browser session. |
| `POST /v1/approval-rules/{id}/dismiss` | Declines an offered rule. It is not offered again. |
| `POST /v1/approval-rules/{id}/renew` | Renews an active rule for 90 days from now, also when it has already expired. Works only from a browser session. |
| `DELETE /v1/approval-rules/{id}` | Revokes an active rule. |

When the state of the rule does not fit the route, the engine answers `409 approval_rule_wrong_state`. Every field of a rule is listed in “Reference: desktop app, rules, schedules and problem reports”.
