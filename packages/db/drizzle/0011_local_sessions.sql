CREATE TABLE `one_time_links` (
	`id` text PRIMARY KEY NOT NULL,
	`secret_hash` text NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`secret_hash` text NOT NULL,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
-- Nobody signs up any more. A database that has an account keeps it, with everything it owns.
INSERT INTO `user` (`id`, `name`, `email`)
SELECT 'owner', 'Owner', 'owner@localhost' WHERE NOT EXISTS (SELECT 1 FROM `user`);
