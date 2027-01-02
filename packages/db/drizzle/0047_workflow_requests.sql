CREATE TABLE `workflow_requests` (
	`workflow` text NOT NULL,
	`key` text NOT NULL,
	`payload` text NOT NULL,
	`queue` text,
	`run_at` integer NOT NULL,
	PRIMARY KEY(`workflow`, `key`)
);
--> statement-breakpoint
-- The new engine checks these from now on.
DELETE FROM `jobs` WHERE `type` = 'notification-receipt';
