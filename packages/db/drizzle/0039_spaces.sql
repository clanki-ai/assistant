CREATE TABLE `space_apps` (
	`slug` text PRIMARY KEY NOT NULL,
	`space_id` text NOT NULL,
	FOREIGN KEY (`space_id`) REFERENCES `spaces`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `space_members` (
	`id` text PRIMARY KEY NOT NULL,
	`space_id` text NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`space_id`) REFERENCES `spaces`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `space_members_space` ON `space_members` (`space_id`);--> statement-breakpoint
CREATE TABLE `space_tables` (
	`entity_id` integer PRIMARY KEY NOT NULL,
	`space_id` text NOT NULL,
	FOREIGN KEY (`entity_id`) REFERENCES `ontology_entities`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`space_id`) REFERENCES `spaces`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `spaces` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `one_time_links` ADD `member_id` text REFERENCES space_members(id) ON DELETE cascade;--> statement-breakpoint
ALTER TABLE `sessions` ADD `member_id` text REFERENCES space_members(id) ON DELETE cascade;