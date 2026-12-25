-- Migration number: 0035 	 2026-12-25T01:00:00.000Z
-- One post Autopilot makes by itself, from the idea to the finished draft. The settings are in the settings table
-- (autopilot.settings). Rows are pruned after RETENTION_DAYS.autopilotRuns.
CREATE TABLE autopilot_runs (
  persona_id TEXT NOT NULL,
  id TEXT NOT NULL,
  -- When the post is meant to go out.
  slot_at INTEGER NOT NULL,
  media TEXT NOT NULL,
  status TEXT NOT NULL,
  -- What is done next while status is preparing.
  step TEXT NOT NULL,
  candidate_id TEXT,
  -- The best picture so far, the one waiting for its check, and the clip made from the best one.
  image_id TEXT,
  draft_id TEXT,
  video_id TEXT,
  publication_id TEXT,
  tries INTEGER NOT NULL,
  failures INTEGER NOT NULL,
  score INTEGER,
  problems TEXT NOT NULL,
  note TEXT NOT NULL,
  error TEXT,
  -- Above 0 while a step runs. A step that stopped half way leaves it behind, which counts as a failure.
  lease_until INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (persona_id, id)
);
-- One open post per planned time, also when two copies of the app plan at once.
CREATE UNIQUE INDEX autopilot_runs_slot ON autopilot_runs(persona_id, slot_at)
  WHERE status IN ('preparing', 'review', 'approved');
CREATE INDEX autopilot_runs_status ON autopilot_runs(persona_id, status, slot_at, id);
CREATE INDEX autopilot_runs_created ON autopilot_runs(persona_id, created_at, id);
