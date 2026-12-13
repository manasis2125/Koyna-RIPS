-- 0007: fc.run identity is (model, model_run_utc, pipeline_version) since 0006.
-- The 0002 key (model, issued_at, pipeline_version) is now wrong: issued_at is wall-clock write time,
-- and two writes in one transaction share now(), so it can reject a valid run. The live 0006 test caught it.
alter table fc.run drop constraint run_model_issued_at_pipeline_version_key;
