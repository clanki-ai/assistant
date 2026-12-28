PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_imap_messages` (
	`integration_id` integer NOT NULL,
	`external_id` text NOT NULL,
	`uid` integer,
	`state` text NOT NULL,
	`failed_at` integer,
	`refused_by` integer,
	PRIMARY KEY(`integration_id`, `external_id`),
	FOREIGN KEY (`integration_id`) REFERENCES `imap_mailboxes`(`integration_id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "imap_messages_state" CHECK(case "__new_imap_messages"."state"
        when 'imported' then "__new_imap_messages"."failed_at" is null and "__new_imap_messages"."refused_by" is null
        when 'failed' then "__new_imap_messages"."failed_at" is not null and "__new_imap_messages"."refused_by" is null
        when 'lastTry' then "__new_imap_messages"."failed_at" is null and "__new_imap_messages"."refused_by" is null
        when 'refused' then "__new_imap_messages"."failed_at" is not null and "__new_imap_messages"."refused_by" is not null
        else false end)
);
--> statement-breakpoint
INSERT INTO `__new_imap_messages`("integration_id", "external_id", "uid", "state", "failed_at", "refused_by") SELECT "integration_id", "external_id", "uid",
	case
		when "failed_at" is null then 'imported'
		when "refused_by" is not null then 'refused'
		when "failed_at" = 0 then 'lastTry'
		else 'failed'
	end,
	nullif("failed_at", 0), "refused_by" FROM `imap_messages`;--> statement-breakpoint
DROP TABLE `imap_messages`;--> statement-breakpoint
ALTER TABLE `__new_imap_messages` RENAME TO `imap_messages`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `imap_messages_uid` ON `imap_messages` (`integration_id`,`uid`);