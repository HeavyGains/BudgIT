ALTER TABLE `bills` ADD `note` text;--> statement-breakpoint
ALTER TABLE `bills` ADD `rules` text;--> statement-breakpoint
ALTER TABLE `bills` ADD `checked_tx_id` integer;--> statement-breakpoint
ALTER TABLE `bills` ADD `skip_tx_ids` text DEFAULT '[]' NOT NULL;