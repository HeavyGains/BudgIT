CREATE TABLE `questions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`subject` text NOT NULL,
	`suggested_name` text,
	`suggestion` text,
	`choices` text DEFAULT '[]' NOT NULL,
	`confidence` real,
	`note` text,
	`status` text DEFAULT 'open' NOT NULL,
	`answer` text,
	`created_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	`answered_at` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `questions_kind_subject` ON `questions` (`kind`,`subject`);--> statement-breakpoint
CREATE INDEX `questions_status` ON `questions` (`status`);