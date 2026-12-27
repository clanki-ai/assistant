-- Automations from before get a provider that the user can change, because the column needs a value.
ALTER TABLE `automations` ADD `provider` text DEFAULT 'claude' NOT NULL;--> statement-breakpoint
ALTER TABLE `automations` ADD `model` text;
