CREATE TABLE `icloud_contacts` (
	`integration_id` integer NOT NULL,
	`url` text NOT NULL,
	`version` text NOT NULL,
	`hash` text NOT NULL,
	PRIMARY KEY(`integration_id`, `url`),
	FOREIGN KEY (`integration_id`) REFERENCES `integrations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `icloud_accounts` ADD `syncs_calendars` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `icloud_accounts` ADD `syncs_contacts` integer DEFAULT false NOT NULL;