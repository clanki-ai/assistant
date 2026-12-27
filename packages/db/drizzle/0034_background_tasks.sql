ALTER TABLE `assistant_messages` ADD `is_report_due` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX `assistant_messages_report_due` ON `assistant_messages` (`id`) WHERE "assistant_messages"."is_report_due";--> statement-breakpoint
ALTER TABLE `assistant_chats` ADD `parent_id` text REFERENCES assistant_chats(id) ON DELETE cascade;--> statement-breakpoint
ALTER TABLE `assistant_chats` ADD `parent_call_id` text;--> statement-breakpoint
CREATE INDEX `assistant_chats_parent` ON `assistant_chats` (`parent_id`);