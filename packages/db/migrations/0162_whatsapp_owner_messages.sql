ALTER TABLE "messages" DROP CONSTRAINT "messages_source_type";--> statement-breakpoint
ALTER TABLE "messages" DROP CONSTRAINT "messages_user_author";--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_source_type" CHECK ("messages"."source_type" in ('chat', 'campaign', 'automation', 'transactional', 'owner_app'));--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_user_author" CHECK (("messages"."author_type" = 'user') = ("messages"."author_user_id" is not null) or "messages"."source_type" = 'owner_app');