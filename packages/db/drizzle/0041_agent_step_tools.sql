-- AI steps no longer have tools. An automation with one failed on each run, so it is turned off instead
-- of running without them.
UPDATE `automations` SET `enabled` = false, `next_run_at` = NULL, `definition` = json_set(`definition`, '$.steps', json((
	SELECT json_group_array(json(
		CASE WHEN `value` ->> '$.type' = 'run_agent'
			THEN json_remove(json_insert(`value`, '$.outputSchema', json('{}')), '$.tools')
			ELSE `value`
		END
	)) FROM json_each(`definition`, '$.steps')
)))
WHERE EXISTS (
	SELECT 1 FROM json_each(`definition`, '$.steps')
	WHERE `value` ->> '$.type' = 'run_agent' AND json_array_length(`value`, '$.tools') > 0
);
--> statement-breakpoint
UPDATE `automation_runs` SET `definition_snapshot` = json_set(`definition_snapshot`, '$.steps', json((
	SELECT json_group_array(json(
		CASE WHEN `value` ->> '$.type' = 'run_agent'
			THEN json_remove(json_insert(`value`, '$.outputSchema', json('{}')), '$.tools')
			ELSE `value`
		END
	)) FROM json_each(`definition_snapshot`, '$.steps')
)))
WHERE EXISTS (
	SELECT 1 FROM json_each(`definition_snapshot`, '$.steps')
	WHERE `value` ->> '$.type' = 'run_agent' AND json_array_length(`value`, '$.tools') > 0
);
