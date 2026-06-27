ALTER TABLE `ontology_entities` ADD `description` text;
--> statement-breakpoint
CREATE TABLE `ontology_entity_columns` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`entity_id` integer NOT NULL,
	`column_name` text NOT NULL,
	`description` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`entity_id`) REFERENCES `ontology_entities`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ontology_entity_columns_entity_column` ON `ontology_entity_columns` (`entity_id`,`column_name`);
