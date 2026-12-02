ALTER TABLE `transactions` ADD `flow` text;--> statement-breakpoint
ALTER TABLE `transactions` ADD `flow_note` text;--> statement-breakpoint
ALTER TABLE `transactions` ADD `flow_by_user` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `transactions` ADD `pair_id` integer;