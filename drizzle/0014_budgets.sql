CREATE TABLE `budgets` (
	`category` text PRIMARY KEY NOT NULL,
	`monthly_cents` integer,
	`pattern` text DEFAULT 'daily' NOT NULL,
	`day` integer,
	`exclude_tx_ids` text DEFAULT '[]' NOT NULL
);
