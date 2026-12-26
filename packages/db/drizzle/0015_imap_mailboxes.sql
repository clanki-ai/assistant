CREATE TABLE `imap_mailboxes` (
	`integration_id` integer PRIMARY KEY NOT NULL,
	`address` text NOT NULL,
	`credential_id` text NOT NULL,
	`uid_validity` text,
	`next_uid` integer DEFAULT 1 NOT NULL,
	`message_count` integer DEFAULT 0 NOT NULL,
	`is_importing` integer DEFAULT false NOT NULL,
	`received_on` text,
	`received_bytes` integer DEFAULT 0 NOT NULL,
	`retried_bytes` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`integration_id`) REFERENCES `integrations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`credential_id`) REFERENCES `stored_credentials`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `imap_messages` (
	`integration_id` integer NOT NULL,
	`external_id` text NOT NULL,
	`uid` integer,
	`failed_at` integer,
	`refused_by` integer,
	PRIMARY KEY(`integration_id`, `external_id`),
	FOREIGN KEY (`integration_id`) REFERENCES `imap_mailboxes`(`integration_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `imap_messages_uid` ON `imap_messages` (`integration_id`,`uid`);