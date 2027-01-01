ALTER TABLE "boards" ADD COLUMN "draft_seq" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "boards" ADD COLUMN "draft_log" text[] DEFAULT '{}' NOT NULL;