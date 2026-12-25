CREATE TABLE `jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`payload` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`run_at` integer NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`locked_by` text,
	`locked_until` integer,
	`last_error` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `jobs_status_run_at` ON `jobs` (`status`,`run_at`);
--> statement-breakpoint
-- Entity data is shared by every account, so only one account may exist.
-- Drop this trigger when data becomes scoped per user.
CREATE TRIGGER `user_single_account` BEFORE INSERT ON `user`
WHEN EXISTS (SELECT 1 FROM `user`)
BEGIN
	SELECT RAISE(ABORT, 'an account already exists');
END;
