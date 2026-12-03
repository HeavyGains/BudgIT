CREATE TABLE `vendor_rules` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`match` text NOT NULL,
	`vendor` text,
	`category` text,
	`created_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `vendor_rules_match_unique` ON `vendor_rules` (`match`);--> statement-breakpoint
ALTER TABLE `transactions` ADD `vendor_key` text;--> statement-breakpoint
ALTER TABLE `transactions` ADD `vendor` text;--> statement-breakpoint
ALTER TABLE `transactions` ADD `category` text;--> statement-breakpoint
ALTER TABLE `transactions` ADD `category_by_user` integer DEFAULT false NOT NULL;