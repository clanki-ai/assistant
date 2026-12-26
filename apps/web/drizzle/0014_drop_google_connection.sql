UPDATE `integrations` SET `status` = 'disconnected', `last_sync_error` = NULL WHERE `type` = 'gmail';--> statement-breakpoint
UPDATE `integration_sync_runs` SET `status` = 'failed', `finished_at` = unixepoch() WHERE `status` = 'running';--> statement-breakpoint
DELETE FROM `jobs` WHERE `type` IN ('gmail-sync', 'schedule:gmail-watch-renewal');--> statement-breakpoint
DROP INDEX `integrations_gmail_address_unique`;--> statement-breakpoint
ALTER TABLE `integrations` DROP COLUMN `credential_ref`;--> statement-breakpoint
ALTER TABLE `integrations` RENAME COLUMN `gmail_address` TO `last_address`;--> statement-breakpoint
ALTER TABLE `integrations` DROP COLUMN `watch_expiration`;
