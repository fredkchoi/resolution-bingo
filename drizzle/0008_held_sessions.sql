ALTER TABLE "sessions" ADD COLUMN "held_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "asked_to_get_in_at" timestamp with time zone;