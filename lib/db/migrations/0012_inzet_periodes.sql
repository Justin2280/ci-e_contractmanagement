CREATE TABLE "inzet_periodes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"inzet_id" uuid NOT NULL,
	"volgnr" integer NOT NULL,
	"soort" text NOT NULL,
	"einddatum" date,
	"einddatum_type" "einddatum_type" NOT NULL,
	"beeindigd" boolean DEFAULT false NOT NULL,
	"contractnummer" text,
	"bron" text,
	"email_id" uuid,
	"user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "inzet_periodes" ADD CONSTRAINT "inzet_periodes_inzet_id_inzetten_id_fk" FOREIGN KEY ("inzet_id") REFERENCES "public"."inzetten"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inzet_periodes" ADD CONSTRAINT "inzet_periodes_email_id_emails_in_id_fk" FOREIGN KEY ("email_id") REFERENCES "public"."emails_in"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inzet_periodes" ADD CONSTRAINT "inzet_periodes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "inzet_periodes_inzet_idx" ON "inzet_periodes" USING btree ("inzet_id");