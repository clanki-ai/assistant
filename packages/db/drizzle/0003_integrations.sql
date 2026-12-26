ALTER TABLE `ontology_entities` ADD `managed_by` text;
--> statement-breakpoint
ALTER TABLE `ontology_entities` ADD `contract_version` integer;
--> statement-breakpoint
CREATE TABLE `integrations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`type` text NOT NULL,
	`display_name` text NOT NULL,
	`status` text NOT NULL,
	`config` text NOT NULL,
	`credential_ref` text,
	`contract_version` integer NOT NULL,
	`last_sync_at` integer,
	`last_sync_error` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `integrations_user_type_unique` ON `integrations` (`user_id`,`type`);
--> statement-breakpoint
CREATE TABLE `integration_sync_runs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`integration_id` integer NOT NULL,
	`status` text NOT NULL,
	`started_at` integer NOT NULL,
	`finished_at` integer,
	`stats` text NOT NULL,
	`cursor_before` text,
	`cursor_after` text,
	FOREIGN KEY (`integration_id`) REFERENCES `integrations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `integration_external_ids` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`integration_id` integer NOT NULL,
	`external_kind` text NOT NULL,
	`external_id` text NOT NULL,
	`entity_name` text NOT NULL,
	`row_id` integer NOT NULL,
	FOREIGN KEY (`integration_id`) REFERENCES `integrations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `integration_external_ids_unique` ON `integration_external_ids` (`integration_id`,`external_kind`,`external_id`);
