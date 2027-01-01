# PROJ-13: Set the signing secret of a webhook that a workflow trigger created

## Summary

When a workflow has a webhook trigger with `verify: stripe-signature` or `verify: github-hmac`, the engine creates the hook with a random placeholder secret (`apps/engine/src/webhooks/inbound/service.ts`). Nobody sees that secret, and no surface can replace it: `rotateInboundSecret` is called only by tests. Every correctly signed call from the real sender is refused. This feature lets an authorized person set the secret and shows when it is still missing.

## User stories

- As a workspace administrator I want to enter the signing secret of my sender on the workflow's webhook, so that its calls are accepted.
- As an operator I want to do the same with the CLI, so that I can script the setup.
- As a person working in the chat or over MCP I want to see that the secret is still missing and where to set it, so that I do not hunt for a delivery problem.

## Acceptance criteria

- AC-1: After saving a workflow whose trigger verifies signatures, reading the hook over HTTP, CLI and MCP and opening the workflow in the Cockpit shows that the signing secret is still missing.
- AC-2: A person with the permission `inbound_hook:write` sets the secret over HTTP, with `subkit hooks set-secret <id> --secret-file <path|->`, or with the field “Set signing secret” on the webhook card in the Cockpit. Afterwards the hook no longer shows the secret as missing.
- AC-3: After that, a delivery signed with the new secret is accepted, or held for approval as today. A delivery signed with the previous secret is answered with 401.
- AC-4: No response, log line, audit entry or command output contains the secret. The audit entry names the person and the hook.
- AC-5: Changing the workflow or the trigger's `events` later keeps the address and the secret.
- AC-6: Without `inbound_hook:write` the request is answered with 403. A hook of another workspace is answered with 404. In both cases the stored secret stays unchanged.
- AC-7: An empty secret is refused with a message that names the problem, and the stored secret stays unchanged.
- AC-8: The guidance and the hint in the engine log name the new way to set the secret instead of `rotateInboundSecret`.

## Edge cases

- Hooks that exist before this change: a hook whose secret was only ever the placeholder shows as missing. When the engine cannot tell, it shows no warning rather than a wrong one, and the secret can be set all the same.
- A hook with `verify: none` never shows a missing secret.
- Two people set the secret at the same time: the last one wins, and the audit records both.

## Out of scope

- An MCP or chat tool that accepts the secret. A secret must not pass through a model.
- Changing the event filter of a standalone hook.
- Accepting the old and the new secret in parallel during a changeover.

## Decisions

- The secret is write-only on every surface.
- The CLI reads it from a file or from standard input, never from an argument, because arguments end up in the shell history.
- Interface texts and documentation exist in German and English.

## Open questions

- None.
