ALTER TABLE `assistant_chats` ADD `next_provider` text;--> statement-breakpoint
ALTER TABLE `assistant_chats` ADD `next_model` text;--> statement-breakpoint
ALTER TABLE `assistant_chats` ADD `session_id` text;--> statement-breakpoint
ALTER TABLE `assistant_chats` ADD `needs_handover` integer DEFAULT false NOT NULL;