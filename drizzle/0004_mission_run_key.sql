ALTER TABLE mission_runs ADD COLUMN run_key TEXT;
--> statement-breakpoint
CREATE UNIQUE INDEX mission_runs_run_key_unique ON mission_runs (run_key);
