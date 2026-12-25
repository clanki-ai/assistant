DROP TABLE IF EXISTS `todos`;
--> statement-breakpoint
CREATE TABLE `ontology_entities` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ontology_entities_name_unique` ON `ontology_entities` (`name`);
--> statement-breakpoint
CREATE TABLE `ontology_links` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`source_entity_id` integer NOT NULL,
	`target_entity_id` integer NOT NULL,
	`link_name` text NOT NULL,
	`column_name` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`source_entity_id`) REFERENCES `ontology_entities`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`target_entity_id`) REFERENCES `ontology_entities`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ontology_links_source_link_name` ON `ontology_links` (`source_entity_id`,`link_name`);
