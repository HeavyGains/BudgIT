CREATE TABLE `forecast_lines` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`month` text NOT NULL,
	`kind` text NOT NULL,
	`label` text NOT NULL,
	`category` text,
	`on` text,
	`cents` integer NOT NULL,
	FOREIGN KEY (`month`) REFERENCES `forecast_months`(`month`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `forecast_lines_month` ON `forecast_lines` (`month`);--> statement-breakpoint
CREATE TABLE `forecast_months` (
	`month` text PRIMARY KEY NOT NULL,
	`taken_on` text NOT NULL,
	`created_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `unforeseen` (
	`month` text NOT NULL,
	`category` text NOT NULL,
	PRIMARY KEY(`month`, `category`)
);
