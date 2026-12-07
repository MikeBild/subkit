CREATE TABLE "chat_cards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"conversation_id" uuid NOT NULL,
	"elicitation_id" uuid,
	"kind" text NOT NULL,
	"state" text DEFAULT 'open' NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"action" text,
	"answer" jsonb,
	"reason" text,
	"superseded_by" uuid,
	"subject_type" text,
	"subject_id" uuid,
	"acting_since" timestamp with time zone,
	"resolved_by" uuid,
	"resolved_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_cards_state_check" CHECK ("chat_cards"."state" IN ('open', 'fulfilled', 'superseded', 'expired', 'cancelled')),
	CONSTRAINT "chat_cards_kind_check" CHECK ("chat_cards"."kind" IN ('confirm', 'choice', 'multi', 'text', 'form', 'support', 'status')),
	CONSTRAINT "chat_cards_action_length_check" CHECK ("chat_cards"."action" IS NULL OR length("chat_cards"."action") <= 64),
	CONSTRAINT "chat_cards_reason_length_check" CHECK ("chat_cards"."reason" IS NULL OR length("chat_cards"."reason") <= 200)
);
--> statement-breakpoint
ALTER TABLE "chat_cards" ADD CONSTRAINT "chat_cards_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "subkit"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_cards" ADD CONSTRAINT "chat_cards_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "subkit"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_cards" ADD CONSTRAINT "chat_cards_elicitation_id_conversation_elicitations_id_fk" FOREIGN KEY ("elicitation_id") REFERENCES "subkit"."conversation_elicitations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chat_cards_conversation_idx" ON "chat_cards" USING btree ("tenant_id","conversation_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "chat_cards_elicitation_uidx" ON "chat_cards" USING btree ("elicitation_id");--> statement-breakpoint
CREATE INDEX "chat_cards_subject_idx" ON "chat_cards" USING btree ("tenant_id","subject_type","subject_id");
--> statement-breakpoint
CREATE FUNCTION subkit.hosted_meter_chat_cards() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE v_old uuid; v_new uuid; v_bytes bigint:=0; v_count bigint:=0;
BEGIN
 IF TG_OP<>'INSERT' THEN v_old:=OLD.tenant_id; END IF;
 IF TG_OP<>'DELETE' THEN v_new:=NEW.tenant_id; END IF;
 IF TG_OP='UPDATE' AND v_old IS DISTINCT FROM v_new AND EXISTS(SELECT 1 FROM subkit.tenants WHERE id IN (v_old,v_new) AND origin='self_service') THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='hosted_tenant_transfer_forbidden'; END IF;
 IF TG_OP<>'INSERT' THEN v_bytes:=v_bytes-(COALESCE(octet_length(convert_to(OLD."kind"::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(OLD."state"::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(OLD."payload"::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(OLD."action"::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(OLD."answer"::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(OLD."reason"::text,'UTF8')),0)::bigint);v_count:=v_count-1; END IF;
 IF TG_OP<>'DELETE' THEN v_bytes:=v_bytes+(COALESCE(octet_length(convert_to(NEW."kind"::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(NEW."state"::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(NEW."payload"::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(NEW."action"::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(NEW."answer"::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(NEW."reason"::text,'UTF8')),0)::bigint);v_count:=v_count+1; END IF;
 IF v_bytes<>0 OR v_count<>0 THEN PERFORM subkit.hosted_apply_usage(COALESCE(v_new,v_old),'chat_cards',v_bytes,v_count); END IF;
 RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER hosted_meter_chat_cards AFTER INSERT OR DELETE OR UPDATE ON subkit.chat_cards FOR EACH ROW EXECUTE FUNCTION subkit.hosted_meter_chat_cards();
--> statement-breakpoint
CREATE FUNCTION subkit.chat_cards_follow_elicitation() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE v_state text; v_kind text;
BEGIN
 v_state:=CASE NEW.status::text
  WHEN 'pending' THEN 'open'
  WHEN 'resolved' THEN 'fulfilled'
  WHEN 'timeout' THEN 'expired'
  ELSE CASE WHEN NEW.decision_reason='superseded_by_new_elicitation' THEN 'superseded' ELSE 'cancelled' END
 END;
 IF TG_OP='INSERT' THEN
  v_kind:=CASE
   WHEN NEW.input->>'kind'='support_report' THEN 'support'
   WHEN NEW.tool_name='ask_user_choice' THEN 'choice'
   WHEN NEW.tool_name='ask_user_multi' THEN 'multi'
   WHEN NEW.tool_name='ask_user_text' THEN 'text'
   WHEN NEW.tool_name='ask_user_form' THEN 'form'
   ELSE 'confirm'
  END;
  INSERT INTO subkit.chat_cards(id,tenant_id,conversation_id,elicitation_id,kind,state,expires_at,created_at,updated_at)
  VALUES(NEW.id,NEW.tenant_id,NEW.conversation_id,NEW.id,v_kind,v_state,NEW.expires_at,NEW.created_at,NEW.updated_at)
  ON CONFLICT DO NOTHING;
  UPDATE subkit.chat_cards SET superseded_by=NEW.id,updated_at=now()
   WHERE tenant_id=NEW.tenant_id AND conversation_id=NEW.conversation_id AND state='superseded' AND superseded_by IS NULL AND id<>NEW.id;
  RETURN NULL;
 END IF;
 IF NEW.status IS NOT DISTINCT FROM OLD.status AND NEW.decision_reason IS NOT DISTINCT FROM OLD.decision_reason AND NEW.expires_at IS NOT DISTINCT FROM OLD.expires_at THEN RETURN NULL; END IF;
 UPDATE subkit.chat_cards SET
  state=v_state,
  reason=CASE WHEN v_state='open' THEN NULL ELSE left(NEW.decision_reason,200) END,
  resolved_by=CASE WHEN v_state='open' THEN NULL ELSE NEW.decided_by END,
  resolved_at=CASE WHEN v_state='open' THEN NULL ELSE COALESCE(NEW.decided_at,now()) END,
  acting_since=NULL,
  expires_at=NEW.expires_at,
  updated_at=now()
 WHERE tenant_id=NEW.tenant_id AND elicitation_id=NEW.id;
 RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER chat_cards_follow_elicitation AFTER INSERT OR UPDATE ON subkit.conversation_elicitations FOR EACH ROW EXECUTE FUNCTION subkit.chat_cards_follow_elicitation();
