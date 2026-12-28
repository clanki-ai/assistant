-- SQLite adds a required column only with a default. No row keeps this one, and Clanki always gives a value.
ALTER TABLE `ontology_entities` ADD `table_name` text DEFAULT '' NOT NULL;--> statement-breakpoint
UPDATE `ontology_entities` SET `table_name` = 'entity_' || `name`;--> statement-breakpoint
CREATE UNIQUE INDEX `ontology_entities_table_name_unique` ON `ontology_entities` (`table_name`);
