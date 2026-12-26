INSERT INTO `clanki_settings` (`name`, `value`) SELECT 'gmail-notice', 'true' WHERE EXISTS (SELECT 1 FROM `integrations` WHERE `type` = 'gmail');
