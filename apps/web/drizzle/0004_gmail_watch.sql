ALTER TABLE `integrations` ADD `gmail_address` text;
--> statement-breakpoint
ALTER TABLE `integrations` ADD `watch_expiration` integer;
--> statement-breakpoint
CREATE UNIQUE INDEX `integrations_gmail_address_unique` ON `integrations` (`gmail_address`);
