CREATE TABLE "mail_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	CONSTRAINT "told_once" UNIQUE("user_id","key")
);
--> statement-breakpoint
ALTER TABLE "login_tokens" ADD COLUMN "kind" text DEFAULT 'sign_in' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "email_confirmed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "mail_log" ADD CONSTRAINT "mail_log_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Until now the only way in was an emailed link, so anyone who has been in, or written something, has confirmed their address.
UPDATE "users" SET "email_confirmed_at" = now() WHERE "id" IN (SELECT "user_id" FROM "sessions") OR "id" IN (SELECT "m"."user_id" FROM "memberships" "m" JOIN "boards" "b" ON "b"."membership_id" = "m"."id" JOIN "resolutions" "r" ON "r"."board_id" = "b"."id");
--> statement-breakpoint
-- Ticks made before these emails existed are old news: nobody should hear about them now.
UPDATE "events" SET "email_status" = 'none' WHERE "email_status" = 'pending';
