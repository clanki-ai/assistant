DROP INDEX `assistant_messages_report_due`;--> statement-breakpoint
CREATE INDEX `assistant_messages_waiting` ON `assistant_messages` (`chat_id`) WHERE "assistant_messages"."status" = 'waiting';--> statement-breakpoint
ALTER TABLE `assistant_messages` DROP COLUMN `is_report_due`;--> statement-breakpoint
ALTER TABLE `assistant_chats` ADD `is_thread` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `assistant_chats_one_thread` ON `assistant_chats` (`user_id`) WHERE "assistant_chats"."is_thread";