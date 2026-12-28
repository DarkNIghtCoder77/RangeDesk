BEGIN;
-- Upgrade the old maximum-speed defaults once. Keep custom request budgets.
UPDATE settings SET value=json_set(value,'$.limits.per_host',16,'$.limits.requests',32)
WHERE COALESCE(json_extract(value,'$.limits.maximum_speed'),1)=1
  AND json_extract(value,'$.limits.per_host')=4
  AND json_extract(value,'$.limits.requests')=12;
PRAGMA user_version=4;
COMMIT;
