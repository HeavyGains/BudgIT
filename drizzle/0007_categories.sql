CREATE TABLE `categories` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`builtin` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `categories_name_unique` ON `categories` (`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `categories_builtin_unique` ON `categories` (`builtin`);--> statement-breakpoint
INSERT INTO `categories` (`name`, `kind`, `sort_order`, `builtin`) VALUES
	('Housing', 'spending', 1, 'Housing'),
	('Utilities', 'spending', 2, 'Utilities'),
	('Phone & internet', 'spending', 3, 'Phone & internet'),
	('Groceries', 'spending', 4, 'Groceries'),
	('Dining', 'spending', 5, 'Dining'),
	('Gas & fuel', 'spending', 6, 'Gas & fuel'),
	('Auto', 'spending', 7, 'Auto'),
	('Insurance', 'spending', 8, 'Insurance'),
	('Subscriptions', 'spending', 9, 'Subscriptions'),
	('Shopping', 'spending', 10, 'Shopping'),
	('Home & garden', 'spending', 11, 'Home & garden'),
	('Health', 'spending', 12, 'Health'),
	('Fitness', 'spending', 13, 'Fitness'),
	('Personal care', 'spending', 14, 'Personal care'),
	('Pets', 'spending', 15, 'Pets'),
	('Entertainment', 'spending', 16, 'Entertainment'),
	('Travel', 'spending', 17, 'Travel'),
	('Education', 'spending', 18, 'Education'),
	('Payments to people', 'spending', 19, 'Payments to people'),
	('Debt payments', 'spending', 20, 'Debt payments'),
	('Fees', 'spending', 21, 'Fees'),
	('Paycheck', 'income', 1, 'Paycheck'),
	('Interest', 'income', 2, 'Interest'),
	('Money from people', 'income', 3, 'Money from people'),
	('Other income', 'income', 4, 'Other income');