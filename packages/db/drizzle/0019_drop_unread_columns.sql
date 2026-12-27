ALTER TABLE `automation_runs` DROP COLUMN `workflow_instance_id`;--> statement-breakpoint
ALTER TABLE `integration_sync_runs` DROP COLUMN `cursor_before`;--> statement-breakpoint
ALTER TABLE `integration_sync_runs` DROP COLUMN `cursor_after`;--> statement-breakpoint
ALTER TABLE `integrations` DROP COLUMN `display_name`;--> statement-breakpoint
ALTER TABLE `integrations` DROP COLUMN `config`;--> statement-breakpoint
ALTER TABLE `integrations` DROP COLUMN `contract_version`;