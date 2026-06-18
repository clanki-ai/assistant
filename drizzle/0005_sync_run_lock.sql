CREATE UNIQUE INDEX `integration_sync_runs_one_running` ON `integration_sync_runs` (`integration_id`) WHERE `status` = 'running';
