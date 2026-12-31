CREATE TABLE "fgo_accounts" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_id" text NOT NULL,
	"mid" text NOT NULL,
	"revision" text NOT NULL,
	"encrypted_value" text NOT NULL,
	"authorized_at" text NOT NULL,
	"expires_at" text,
	CONSTRAINT "fgo_accounts_owner_mid_unique" UNIQUE("owner_id","mid"),
	CONSTRAINT "fgo_accounts_mid_valid" CHECK (length(trim("fgo_accounts"."mid")) > 0)
);
--> statement-breakpoint
ALTER TABLE "fgo_accounts" ADD CONSTRAINT "fgo_accounts_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;