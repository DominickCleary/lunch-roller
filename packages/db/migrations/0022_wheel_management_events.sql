CREATE TABLE "wheel_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"draw_local_date" date NOT NULL,
	"place_id" uuid,
	"place_name" text,
	"description" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wheel_event_kind" CHECK ("wheel_events"."kind" in ('place-added','place-updated','odds-changed','spin-skipped','skip-cancelled','schedule-changed','rules-changed'))
);
--> statement-breakpoint
CREATE INDEX "wheel_event_draw_date" ON "wheel_events" USING btree ("draw_local_date","created_at");--> statement-breakpoint
CREATE INDEX "wheel_event_created" ON "wheel_events" USING btree ("created_at");