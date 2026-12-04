CREATE TABLE `bills` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`match` text NOT NULL,
	`vendor` text NOT NULL,
	`category` text,
	`cadence` text NOT NULL,
	`fixed` integer NOT NULL,
	`typical_cents` integer NOT NULL,
	`low_cents` integer NOT NULL,
	`high_cents` integer NOT NULL,
	`anchor_day` integer NOT NULL,
	`first_date` text NOT NULL,
	`last_date` text NOT NULL,
	`next_date` text NOT NULL,
	`count` integer NOT NULL,
	`confidence` text NOT NULL,
	`tx_ids` text DEFAULT '[]' NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`status` text DEFAULT 'suggested' NOT NULL,
	`user_cents` integer,
	`user_next_date` text,
	`updated_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `bills_match` ON `bills` (`match`);