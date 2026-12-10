ALTER TABLE `categories` ADD `bucket` text;--> statement-breakpoint
UPDATE `categories` SET `bucket` = 'need' WHERE `builtin` IN ('Housing', 'Utilities', 'Phone & internet', 'Groceries', 'Gas & fuel', 'Auto', 'Insurance', 'Health', 'Pets', 'Education', 'Fees');--> statement-breakpoint
UPDATE `categories` SET `bucket` = 'want' WHERE `builtin` IN ('Dining', 'Subscriptions', 'Shopping', 'Home & garden', 'Fitness', 'Personal care', 'Entertainment', 'Travel', 'Payments to people');--> statement-breakpoint
UPDATE `categories` SET `bucket` = 'save' WHERE `builtin` = 'Debt payments';
