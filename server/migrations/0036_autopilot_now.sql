-- Migration number: 0036 	 2026-12-25T02:00:00.000Z
-- "Make a post now": such a run is worked on while Autopilot is off, and always waits for the user's yes.
ALTER TABLE autopilot_runs ADD COLUMN manual INTEGER NOT NULL DEFAULT 0;
-- What the watermark step did with the newest picture or clip. NULL when it did not run.
ALTER TABLE autopilot_runs ADD COLUMN watermark TEXT;
