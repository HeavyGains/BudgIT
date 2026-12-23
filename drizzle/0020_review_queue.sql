ALTER TABLE `transactions` ADD `reviewed` integer DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE `transactions` SET `reviewed` = 1;
