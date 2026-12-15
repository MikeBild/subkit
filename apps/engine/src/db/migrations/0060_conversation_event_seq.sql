CREATE SEQUENCE IF NOT EXISTS "conversation_event_seq";--> statement-breakpoint
ALTER TABLE "conversation_messages" ADD COLUMN "seq" bigint;--> statement-breakpoint
ALTER TABLE "conversation_messages" ALTER COLUMN "seq" SET DEFAULT nextval('conversation_event_seq');--> statement-breakpoint
ALTER TABLE "conversation_tool_calls" ADD COLUMN "seq" bigint;--> statement-breakpoint
ALTER TABLE "conversation_tool_calls" ALTER COLUMN "seq" SET DEFAULT nextval('conversation_event_seq');
