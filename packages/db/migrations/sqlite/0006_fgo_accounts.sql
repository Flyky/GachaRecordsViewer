CREATE TABLE `fgo_accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`mid` text NOT NULL,
	`revision` text NOT NULL,
	`encrypted_value` text NOT NULL,
	`authorized_at` text NOT NULL,
	`expires_at` text,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "fgo_accounts_mid_valid" CHECK(length(trim("fgo_accounts"."mid")) > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `fgo_accounts_owner_mid_unique` ON `fgo_accounts` (`owner_id`,`mid`);