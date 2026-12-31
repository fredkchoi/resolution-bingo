ALTER TABLE "group_create_links" DROP CONSTRAINT "group_create_links_used_by_group_id_groups_id_fk";
--> statement-breakpoint
ALTER TABLE "sessions" DROP CONSTRAINT "sessions_acting_as_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "removed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "group_create_links" ADD CONSTRAINT "group_create_links_used_by_group_id_groups_id_fk" FOREIGN KEY ("used_by_group_id") REFERENCES "public"."groups"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_acting_as_user_id_users_id_fk" FOREIGN KEY ("acting_as_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resolutions" ADD CONSTRAINT "position_on_board" CHECK ("resolutions"."position" between 0 and 24 and "resolutions"."position" <> 12);