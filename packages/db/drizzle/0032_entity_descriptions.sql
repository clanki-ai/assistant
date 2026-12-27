CREATE TABLE `ontology_columns` (
	`entity_id` integer NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`is_managed` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`entity_id`, `name`),
	FOREIGN KEY (`entity_id`) REFERENCES `ontology_entities`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `ontology_entities` ADD `description` text;
--> statement-breakpoint
UPDATE `ontology_entities` SET `description` = 'Mail from the connected mailbox, as of the last sync. One row for each message.', `contract_version` = 3
WHERE `managed_by` = 'gmail' AND `name` = 'email';
--> statement-breakpoint
INSERT INTO `ontology_columns` (`entity_id`, `name`, `description`, `is_managed`)
SELECT `entity`.`id`, `managed`.`name`, `managed`.`description`, true
FROM `ontology_entities` AS `entity`
JOIN (
	SELECT 'subject' AS `name`, 'The subject line' AS `description` UNION ALL
	SELECT 'sender_email', 'The address of the sender, in lowercase' UNION ALL
	SELECT 'snippet', 'The start of the text, for a preview' UNION ALL
	SELECT 'body_text', 'The message as plain text. Empty when the sender sent only HTML' UNION ALL
	SELECT 'body_html', 'The message as HTML, often very long. Use body_text when it is not empty' UNION ALL
	SELECT 'received_at', 'When it arrived, in milliseconds since 1970 (UTC)'
) AS `managed`
WHERE `entity`.`managed_by` = 'gmail' AND `entity`.`name` = 'email';
--> statement-breakpoint
-- No sync fills it any more. It can hold rows from the time of Google's API, so it stays.
UPDATE `ontology_entities` SET `managed_by` = NULL, `contract_version` = NULL
WHERE `managed_by` = 'gmail' AND `name` = 'person';
