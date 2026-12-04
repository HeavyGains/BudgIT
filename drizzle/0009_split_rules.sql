CREATE TABLE `split_rules` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`match` text NOT NULL,
	`parts` text NOT NULL,
	`created_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `split_rules_match_unique` ON `split_rules` (`match`);--> statement-breakpoint
ALTER TABLE `transaction_splits` ADD `by_rule` integer DEFAULT false NOT NULL;