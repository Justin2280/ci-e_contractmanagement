ALTER TABLE "inzetten" ADD COLUMN "zonder_toeslag" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "tarieven" ADD COLUMN "bedrag_incl_toeslag" numeric(8, 2);--> statement-breakpoint
ALTER TABLE "tarieven" ADD COLUMN "toeslag_toelichting" text;