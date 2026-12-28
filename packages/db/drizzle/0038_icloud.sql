CREATE TABLE `icloud_accounts` (
	`integration_id` integer PRIMARY KEY NOT NULL,
	`address` text NOT NULL,
	`credential_id` text NOT NULL,
	FOREIGN KEY (`integration_id`) REFERENCES `integrations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`credential_id`) REFERENCES `stored_credentials`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `icloud_calendars` (
	`integration_id` integer NOT NULL,
	`url` text NOT NULL,
	`name` text NOT NULL,
	`is_synced` integer DEFAULT true NOT NULL,
	PRIMARY KEY(`integration_id`, `url`),
	FOREIGN KEY (`integration_id`) REFERENCES `icloud_accounts`(`integration_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `icloud_events` (
	`integration_id` integer NOT NULL,
	`external_id` text NOT NULL,
	`hash` text NOT NULL,
	`ends_at` integer NOT NULL,
	PRIMARY KEY(`integration_id`, `external_id`),
	FOREIGN KEY (`integration_id`) REFERENCES `integrations`(`id`) ON UPDATE no action ON DELETE cascade
);
