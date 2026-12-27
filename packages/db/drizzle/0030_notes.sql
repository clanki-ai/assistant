CREATE TABLE `assistant_notes` (
	`user_id` text NOT NULL,
	`topic` text NOT NULL,
	`text` text NOT NULL,
	PRIMARY KEY(`user_id`, `topic`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `assistant_chats` ADD `notes_hash` text;