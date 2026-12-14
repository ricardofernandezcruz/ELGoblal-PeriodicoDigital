CREATE TABLE "article_reads_daily" (
	"article_id" uuid NOT NULL,
	"day" date NOT NULL,
	"reads" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "article_reads_daily_article_id_day_pk" PRIMARY KEY("article_id","day")
);
--> statement-breakpoint
CREATE TABLE "front_poll_votes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"poll_id" uuid NOT NULL,
	"option" integer NOT NULL,
	"voter" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "front_polls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"question" text NOT NULL,
	"options" text[] NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"closed_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "front_polls_options" CHECK (array_length("front_polls"."options", 1) between 2 and 3)
);
--> statement-breakpoint
ALTER TABLE "article_reads_daily" ADD CONSTRAINT "article_reads_daily_article_id_articles_id_fk" FOREIGN KEY ("article_id") REFERENCES "public"."articles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "front_poll_votes" ADD CONSTRAINT "front_poll_votes_poll_id_front_polls_id_fk" FOREIGN KEY ("poll_id") REFERENCES "public"."front_polls"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "front_polls" ADD CONSTRAINT "front_polls_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "article_reads_daily_day_idx" ON "article_reads_daily" USING btree ("day");--> statement-breakpoint
CREATE UNIQUE INDEX "front_poll_votes_once_idx" ON "front_poll_votes" USING btree ("poll_id","voter");--> statement-breakpoint
CREATE INDEX "front_polls_active_idx" ON "front_polls" USING btree ("active","created_at");