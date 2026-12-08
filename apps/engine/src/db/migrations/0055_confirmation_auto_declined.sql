UPDATE "conversation_tool_calls" SET "confirmation_state" = 'declined' WHERE "confirmation_state" = 'auto_declined';--> statement-breakpoint
UPDATE "conversation_messages" SET "content" = jsonb_set("content", '{to_state}', '"declined"') WHERE "content"->>'kind' = 'confirmation_decision' AND "content"->>'to_state' = 'auto_declined';
