---
slug: execution-identity-and-permission
summary: See who triggered a run and what it may do.
section: operate
order: 4
audience: operator
---
## Execution identity and permission

Every run involves four separate things: who triggered it, how it signs in, what it may do and what a person approved. You need this chapter when a workflow should run only for particular signed-in people or apps, or when you want to attribute a run afterwards. Afterwards you know where to find a run's identity and which details cannot establish it.

### The four concepts

- `$caller` answers who authenticated this run.
- Connector credentials authenticate an outbound request to another service.
- RBAC, role-based access control, decides which workflows and resources that principal may use. A principal is the authenticated identity, meaning a person, an app or a key.
- A person's approval permits a reviewed reach of effect for an environment.

The four are independent. A credential or an approval does not create caller identity and does not replace authorization. The approver need not be the run's caller.

### Who the caller is

HTTP and MCP runs take the caller from their authenticated principal. Trusted callerless webhook and scheduled runs receive `null`. Whoever configured or approved them does not automatically become their caller. Child workflows keep the parent's caller.

If a workflow should run only for a particular authenticated identity, set `required_caller_kind` and `product_id`. Never infer that identity from input fields or `request_source`.

### The signing secret of a workflow’s webhook

A workflow with a webhook trigger that checks signatures gets its address as soon as it is active. SubKit does not know the secret of your sender yet, so it refuses every signed call with `401`. The webhook card of the workflow then shows **Signing secret missing**, and `secret_missing` is `true` in `subkit hooks get`, over HTTP and in MCP.

Copy the signing secret from the other system, for example from the webhook settings of Stripe or GitHub, and set it in one of three ways. You need the permission `inbound_hook:write`.

- **Cockpit:** open the workflow, choose **Webhook** under **Usage** and fill in **Set signing secret**.
- **Command line:** `subkit hooks set-secret <id> --secret-file <path>`. With `-` instead of the path the command reads standard input. `subkit hooks list` shows the ID.
- **HTTP:** `PUT /v1/webhooks/inbound/{id}/secret` with `{"secret":"…"}`.

The new secret applies at once; calls signed with the previous one are refused with `401`. SubKit stores it encrypted and never shows it again. Later changes to the workflow keep the address and the secret. Never paste the secret into a chat. The audit trail records who set it, not the value.

### Webhooks before the first approval

A signature proves who sent a webhook, not that the workflow may run. Until a person approves the workflow, SubKit keeps each signed delivery and answers `202` with `{"status":"held","reason":"execution_authority_required"}`. After the approval, every kept delivery runs exactly once; a delivery the sender repeats with the same ID is kept and run only once. Kept deliveries expire after 7 days. A hook keeps at most 100 deliveries and 1 MiB per delivery; beyond that SubKit answers `429` or `413` and keeps nothing. Unsigned or wrongly signed deliveries are refused as before. `subkit hooks create` and `subkit workflows create` name the needed approval with its Cockpit link.

### Trace a run

Through HTTP and MCP every run shows source, status, workflow version, execution authority, step evidence and a safe summary under `caller`. It names the stored principal, product, authentication method, channel and origin run, but no credentials and no session identifiers. If the stored identity is missing, it shows `kind: unknown`; a channel alone does not identify a caller.

HTTP audit queries and MCP `list_audit` filter by actor and trace. These records correlate only partially and do not form a complete caller timeline. The exact rules and their limits are in the built-in Core Concepts, Auth Flows and REST API guidance.

### Task runs

A task is a goal with limits that SubKit works towards on its own. For a run of a task, the four concepts read like this:

- **Who it is.** A run acts as the owner of the task, also when a schedule started it and nobody is signed in. Every record of the run carries the access type “task run” with the task and the run, so you can tell it apart from what the owner did by hand.
- **What it may do.** The owner’s role is the upper bound. Within it, the run may only start the workflows and call the connectors bound to the task, in the environment of the task. It cannot create or change workflows, and it cannot start a workflow with `execution_privacy: sensitive`.
- **What a person approved.** A start by hand allows that one run. A start on a schedule needs the standing permission of the task. It is tied to the content of the task: any change to the goal, the plan, the bindings, the schedule, the limits or the environment ends it. A new name does not. Whether a bound workflow may write is decided by the approval of that workflow: when a valid one covers the start, the workflow writes without asking, also when the task has no standing permission. Otherwise its writes are held back and the run asks.
- **Who approved.** The standing permission is given by a person signed in to the Cockpit in the browser, the owner or an admin. That person is recorded as the approver and does not become the caller of the runs.

Before every background round, SubKit checks again that the owner is still active, the run is still open, the task is neither paused nor archived, and the standing permission of the run has not been revoked. If one of these fails, the round does not run.

A person who writes into a run does not widen it. The owner and admins can write; the same limits apply to their rounds. Writes that a run holds back are released by the owner or an admin. They are carried out with the permissions of the run, not with those of the admin, and the audit trail names the person who decided. A result is confirmed or sent back by a person signed in to the Cockpit in the browser, not with an API key, in `subkit` or from an AI client.

In the audit trail, background work of a run is recorded as the system with the scheduler or the queue as its source. Approvals, confirmations and stops name the person who acted. The entries hold identifiers, states and reason codes, never the goal text or an answer.

### In chat: draft, run and cost

If a saved draft changes while you work on it in chat, chat keeps your local edits. A new workflow ends in one card after its trial run. **Save and run now** saves it, turns it on and starts the first run with the inputs of the trial run; **Only save** saves it without a run. A typed “yes” or a workspace approval rule that covers every effect confirms the card just like a click. If nothing should run live yet, choose **Only save**. Later runs of the confirmed version, scheduled ones included, need no further confirmation until you revoke it.

The recorded run shows what actually happened. The chat's model cost is an estimate from the provider's reported usage and the configured prices, not an invoice. The token count includes context that is sent repeatedly across model calls. Short release notes are under **Changes** in the lower-left account menu; unpublished changes are listed separately there.
