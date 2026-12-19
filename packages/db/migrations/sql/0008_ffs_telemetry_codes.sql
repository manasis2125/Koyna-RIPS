-- 0008 store the sub-daily CWC FFS telemetry codes beside the daily codes.
-- Storage only: the api.* views whitelist their codes, so nothing here becomes public and the public
-- freshness time does not change. Grants and RLS on obs.reading are unchanged.
alter table obs.reading drop constraint reading_code_check;
alter table obs.reading add constraint reading_code_check
  check (code in ('HHS', 'FIN', 'FOL', 'FOU', 'STR', 'MPS', 'HHT', 'IPC', 'MPM', 'BAT'));

comment on column obs.reading.code is 'CWC FFS code. FOU is CWC''s pre-2017 outflow code (FOL afterwards). HHT (level sensor, own datum that has jumped between years), IPC and MPM (rain, meaning inferred) and BAT (battery, V) are raw telemetry: never use HHT as a reservoir level without a verified offset.';
