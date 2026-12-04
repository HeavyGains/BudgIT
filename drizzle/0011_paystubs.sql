CREATE TABLE `paystubs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`match` text NOT NULL,
	`employer` text NOT NULL,
	`gross_cents` integer NOT NULL,
	`income_category` text,
	`lines` text NOT NULL,
	`created_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `paystubs_match_unique` ON `paystubs` (`match`);--> statement-breakpoint
INSERT INTO `category_groups` (`name`, `kind`, `sort_order`)
	SELECT 'Taxes', 'spending', (SELECT coalesce(min(`sort_order`), (SELECT coalesce(max(`sort_order`), 0) + 1 FROM `category_groups`)) FROM `category_groups` WHERE `kind` = 'income')
	WHERE NOT EXISTS (SELECT 1 FROM `category_groups` WHERE lower(`name`) = 'taxes');--> statement-breakpoint
INSERT INTO `category_groups` (`name`, `kind`, `sort_order`)
	SELECT 'Benefits', 'spending', (SELECT `sort_order` + 1 FROM `category_groups` WHERE lower(`name`) = 'taxes')
	WHERE NOT EXISTS (SELECT 1 FROM `category_groups` WHERE lower(`name`) = 'benefits');--> statement-breakpoint
-- Income stays last: the new spending groups go just before it.
UPDATE `category_groups` SET `sort_order` = `sort_order` + 2 WHERE `kind` = 'income';--> statement-breakpoint
INSERT INTO `categories` (`name`, `kind`, `sort_order`, `group_id`)
	SELECT v.`name`, 'spending', v.`sort`, coalesce(
		(SELECT `id` FROM `category_groups` WHERE lower(`name`) = lower(v.`grp`)),
		(SELECT `id` FROM `category_groups` WHERE lower(`name`) = 'benefits'))
	FROM (
		SELECT 'Federal income tax' AS `name`, 'Taxes' AS `grp`, 1 AS `sort`
		UNION ALL SELECT 'State income tax', 'Taxes', 2
		UNION ALL SELECT 'Social Security', 'Taxes', 3
		UNION ALL SELECT 'Medicare', 'Taxes', 4
		UNION ALL SELECT 'Health insurance', 'Benefits', 1
		UNION ALL SELECT 'Dental', 'Benefits', 2
		UNION ALL SELECT 'Vision', 'Benefits', 3
		UNION ALL SELECT 'Life insurance', 'Benefits', 4
		UNION ALL SELECT '401(k)', 'Debt & Savings', 101
		UNION ALL SELECT 'HSA', 'Debt & Savings', 102
	) AS v
	WHERE NOT EXISTS (SELECT 1 FROM `categories` c WHERE lower(c.`name`) = lower(v.`name`));
