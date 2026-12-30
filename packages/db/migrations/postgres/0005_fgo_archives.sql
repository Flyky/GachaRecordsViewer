CREATE TABLE "fgo_gacha_counts" (
	"owner_id" text NOT NULL,
	"profile_id" text NOT NULL,
	"gacha_id" text NOT NULL,
	"num" integer NOT NULL,
	"ten_num" integer NOT NULL,
	"observed_at" text NOT NULL,
	CONSTRAINT "fgo_gacha_counts_profile_id_gacha_id_pk" PRIMARY KEY("profile_id","gacha_id"),
	CONSTRAINT "fgo_counts_valid" CHECK ("fgo_gacha_counts"."num" >= 0 AND "fgo_gacha_counts"."ten_num" >= 0)
);
--> statement-breakpoint
CREATE TABLE "fgo_login_snapshots" (
	"owner_id" text NOT NULL,
	"profile_id" text PRIMARY KEY NOT NULL,
	"captured_at" text NOT NULL,
	"source" text NOT NULL,
	"payload_json" text NOT NULL,
	CONSTRAINT "fgo_login_source_valid" CHECK ("fgo_login_snapshots"."source" IN ('file', 'online'))
);
--> statement-breakpoint
CREATE TABLE "fgo_profiles" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_id" text NOT NULL,
	"master_id" text NOT NULL,
	"friend_code" text,
	"name" text NOT NULL,
	"level" integer,
	"created_at" text NOT NULL,
	"data_version" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "fgo_profiles_owner_id_unique" UNIQUE("owner_id","id"),
	CONSTRAINT "fgo_profiles_master_unique" UNIQUE("owner_id","master_id"),
	CONSTRAINT "fgo_master_valid" CHECK (length(trim("fgo_profiles"."master_id")) > 0),
	CONSTRAINT "fgo_level_valid" CHECK ("fgo_profiles"."level" IS NULL OR "fgo_profiles"."level" >= 0)
);
--> statement-breakpoint
CREATE TABLE "fgo_summons" (
	"owner_id" text NOT NULL,
	"profile_id" text NOT NULL,
	"gacha_id" text NOT NULL,
	"history_id" text NOT NULL,
	"slot" integer NOT NULL,
	"drawn_at" text NOT NULL,
	"item_id" text NOT NULL,
	"item_type" text NOT NULL,
	"source" text NOT NULL,
	CONSTRAINT "fgo_summons_profile_id_gacha_id_history_id_slot_pk" PRIMARY KEY("profile_id","gacha_id","history_id","slot"),
	CONSTRAINT "fgo_slot_valid" CHECK ("fgo_summons"."slot" >= 0),
	CONSTRAINT "fgo_summon_source_valid" CHECK ("fgo_summons"."source" IN ('file', 'online'))
);
--> statement-breakpoint
ALTER TABLE "fgo_gacha_counts" ADD CONSTRAINT "fgo_gacha_counts_owner_id_profile_id_fgo_profiles_owner_id_id_fk" FOREIGN KEY ("owner_id","profile_id") REFERENCES "public"."fgo_profiles"("owner_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fgo_login_snapshots" ADD CONSTRAINT "fgo_login_snapshots_owner_id_profile_id_fgo_profiles_owner_id_id_fk" FOREIGN KEY ("owner_id","profile_id") REFERENCES "public"."fgo_profiles"("owner_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fgo_profiles" ADD CONSTRAINT "fgo_profiles_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fgo_summons" ADD CONSTRAINT "fgo_summons_owner_id_profile_id_fgo_profiles_owner_id_id_fk" FOREIGN KEY ("owner_id","profile_id") REFERENCES "public"."fgo_profiles"("owner_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "fgo_summons_time_idx" ON "fgo_summons" USING btree ("owner_id","profile_id","drawn_at");--> statement-breakpoint
CREATE INDEX "fgo_summons_gacha_time_idx" ON "fgo_summons" USING btree ("owner_id","profile_id","gacha_id","drawn_at");