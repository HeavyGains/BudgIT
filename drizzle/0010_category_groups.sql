CREATE TABLE `category_groups` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `category_groups_name_unique` ON `category_groups` (`name`);--> statement-breakpoint
ALTER TABLE `categories` ADD `group_id` integer REFERENCES category_groups(id);--> statement-breakpoint
INSERT INTO `category_groups` (`id`, `name`, `kind`, `sort_order`) VALUES
	(1, 'Home & Bills', 'spending', 1),
	(2, 'Getting Around', 'spending', 2),
	(3, 'Food', 'spending', 3),
	(4, 'Lifestyle', 'spending', 4),
	(5, 'People & Giving', 'spending', 5),
	(6, 'Debt & Savings', 'spending', 6),
	(7, 'Income', 'income', 7);--> statement-breakpoint
UPDATE `categories` SET `group_id` = CASE
	WHEN `kind` = 'income' THEN 7
	WHEN `builtin` IN ('Housing', 'Utilities', 'Phone & internet', 'Insurance', 'Subscriptions', 'Home & garden') THEN 1
	WHEN `builtin` IN ('Gas & fuel', 'Auto') THEN 2
	WHEN `builtin` IN ('Groceries', 'Dining') THEN 3
	WHEN `builtin` IN ('Payments to people') THEN 5
	WHEN `builtin` IN ('Debt payments', 'Fees') THEN 6
	ELSE 4
END;
