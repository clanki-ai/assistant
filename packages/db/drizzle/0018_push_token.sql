ALTER TABLE `sessions` ADD `push_token` text;--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_push_token_unique` ON `sessions` (`push_token`);