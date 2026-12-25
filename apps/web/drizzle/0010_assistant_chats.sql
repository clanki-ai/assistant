CREATE TABLE `clanki_settings` (
	`name` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `assistant_images` (
	`id` text PRIMARY KEY NOT NULL,
	`chat_id` text NOT NULL,
	`mime_type` text NOT NULL,
	`data` blob NOT NULL,
	FOREIGN KEY (`chat_id`) REFERENCES `assistant_chats`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `assistant_images_chat` ON `assistant_images` (`chat_id`);--> statement-breakpoint
CREATE TABLE `assistant_messages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`chat_id` text NOT NULL,
	`role` text NOT NULL,
	`parts` text NOT NULL,
	`status` text NOT NULL,
	`error_code` text,
	`error` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`chat_id`) REFERENCES `assistant_chats`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `assistant_messages_chat` ON `assistant_messages` (`chat_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `assistant_messages_one_running` ON `assistant_messages` (`chat_id`) WHERE "assistant_messages"."status" = 'running';--> statement-breakpoint
CREATE TABLE `assistant_tool_calls` (
	`chat_id` text NOT NULL,
	`call_id` text NOT NULL,
	`name` text NOT NULL,
	`input` text NOT NULL,
	`state` text NOT NULL,
	`result` text,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`chat_id`, `call_id`),
	FOREIGN KEY (`chat_id`) REFERENCES `assistant_chats`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `assistant_chats` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`provider` text NOT NULL,
	`title` text NOT NULL,
	`is_saved` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `assistant_chats_user_updated_at` ON `assistant_chats` (`user_id`,`updated_at`);