ALTER TABLE "draws" ADD COLUMN "spin_starts_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "places" ADD COLUMN "wheel_color" text;--> statement-breakpoint
ALTER TABLE "places" ADD CONSTRAINT "place_wheel_color" CHECK ("places"."wheel_color" ~ '^#[0-9A-Fa-f]{6}$');