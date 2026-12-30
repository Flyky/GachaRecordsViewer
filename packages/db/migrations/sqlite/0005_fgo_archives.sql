CREATE TABLE `fgo_gacha_counts` (
	`owner_id` text NOT NULL,
	`profile_id` text NOT NULL,
	`gacha_id` text NOT NULL,
	`num` integer NOT NULL,
	`ten_num` integer NOT NULL,
	`observed_at` text NOT NULL,
	PRIMARY KEY(`profile_id`, `gacha_id`),
	FOREIGN KEY (`owner_id`,`profile_id`) REFERENCES `fgo_profiles`(`owner_id`,`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "fgo_counts_valid" CHECK("fgo_gacha_counts"."num" >= 0 AND "fgo_gacha_counts"."ten_num" >= 0)
);
--> statement-breakpoint
CREATE TABLE `fgo_login_snapshots` (
	`owner_id` text NOT NULL,
	`profile_id` text PRIMARY KEY NOT NULL,
	`captured_at` text NOT NULL,
	`source` text NOT NULL,
	`payload_json` text NOT NULL,
	FOREIGN KEY (`owner_id`,`profile_id`) REFERENCES `fgo_profiles`(`owner_id`,`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "fgo_login_source_valid" CHECK("fgo_login_snapshots"."source" IN ('file', 'online'))
);
--> statement-breakpoint
CREATE TABLE `fgo_profiles` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`master_id` text NOT NULL,
	`friend_code` text,
	`name` text NOT NULL,
	`level` integer,
	`created_at` text NOT NULL,
	`data_version` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "fgo_master_valid" CHECK(length(trim("fgo_profiles"."master_id")) > 0),
	CONSTRAINT "fgo_level_valid" CHECK("fgo_profiles"."level" IS NULL OR "fgo_profiles"."level" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `fgo_profiles_owner_id_unique` ON `fgo_profiles` (`owner_id`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `fgo_profiles_master_unique` ON `fgo_profiles` (`owner_id`,`master_id`);--> statement-breakpoint
CREATE TABLE `fgo_summons` (
	`owner_id` text NOT NULL,
	`profile_id` text NOT NULL,
	`gacha_id` text NOT NULL,
	`history_id` text NOT NULL,
	`slot` integer NOT NULL,
	`drawn_at` text NOT NULL,
	`item_id` text NOT NULL,
	`item_type` text NOT NULL,
	`source` text NOT NULL,
	PRIMARY KEY(`profile_id`, `gacha_id`, `history_id`, `slot`),
	FOREIGN KEY (`owner_id`,`profile_id`) REFERENCES `fgo_profiles`(`owner_id`,`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "fgo_slot_valid" CHECK("fgo_summons"."slot" >= 0),
	CONSTRAINT "fgo_summon_source_valid" CHECK("fgo_summons"."source" IN ('file', 'online'))
);
--> statement-breakpoint
CREATE INDEX `fgo_summons_time_idx` ON `fgo_summons` (`owner_id`,`profile_id`,`drawn_at`);--> statement-breakpoint
CREATE INDEX `fgo_summons_gacha_time_idx` ON `fgo_summons` (`owner_id`,`profile_id`,`gacha_id`,`drawn_at`);