# UI-11: AI role accepts only capable models (F091)

An AI role only accepts a model that can serve it. The engine rejects a chat model for embeddings or transcription, and the settings select offers only matching models.

Target: Settings

## User stories

- As a workspace admin I want the model list of a role to show only models that can serve it, so that I cannot break embeddings or transcription by mistake.

## Acceptance criteria

- AC-1: Assigning a chat model to the embeddings role returns 422. Proof: test apps/engine/src/api/operations/tests/ai-role-capability.integration.test.ts#a chat model is refused for the embeddings role
- AC-2: Assigning a chat model to the transcription role returns 422. Proof: test apps/engine/src/api/operations/tests/ai-role-capability.integration.test.ts#a chat model is refused for the transcription role
- AC-3: Assigning a chat model to the chat role returns 200. Proof: test apps/engine/src/api/operations/tests/ai-role-capability.integration.test.ts#a chat model stays assignable to the chat role
- AC-4: A special model is rejected for the chat roles. Proof: test packages/shared/src/model-role-capability.test.ts#a special model is refused for the chat roles
- AC-5: The settings select for a role lists only models that can serve it. Proof: test apps/cockpit/src/features/settings/ui/ai-role-routes.test.tsx#offers only models that can serve the chosen role

## Edge cases

- Models of a deployment or a custom server whose names the check cannot know stay selectable for a special role.

## Out of scope

- Grouping the select by model type.

## Open questions

- None.
