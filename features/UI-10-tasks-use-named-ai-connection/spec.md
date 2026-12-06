# UI-10: Tasks accept the named AI connection that chat uses (F059)

One resolver decides whether AI is usable for a role. Tasks, the overview and chat all accept a named AI connection, so a workspace that chats with a named connection can also start tasks.

Target: Settings

## User stories

- As a workspace admin I want tasks to use the AI connection I set up for chat, so that I configure AI once.

## Acceptance criteria

- AC-1: In a self-service workspace with only a named connection, the chat setup returns AI access as configured. Proof: test apps/engine/src/tasks/tests/named-ai-connection-access.integration.test.ts#chat already counts the named connection as configured AI access
- AC-2: The task admission check returns success for the same named connection that chat uses. Proof: test apps/engine/src/tasks/tests/named-ai-connection-access.integration.test.ts#the task admission check accepts the same named connection that chat uses
- AC-3: Starting a task in that workspace is not rejected with "ai_access_missing". Proof: test apps/engine/src/tasks/tests/named-ai-connection-access.integration.test.ts#starting a task is not refused with ai_access_missing

## Edge cases

- A workspace without any AI connection still receives "ai_access_missing" for a task.

## Out of scope

- The clipper and onboarding checks; they move to the same resolver separately.

## Open questions

- None.
