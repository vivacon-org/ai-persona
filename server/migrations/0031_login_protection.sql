-- Migration number: 0031 	 2026-12-24T09:00:00.000Z
-- Login protection: attempt counters with growing locks, and two-factor login (authenticator app + recovery codes).
-- users.failed_logins and users.locked_until are no longer used. They stay for now, because the running version still
-- reads them until the new one is deployed.

-- id: HMAC of what is counted (an email, a network, a user), so the table names nobody. expires_at: the count is forgotten.
CREATE TABLE auth_throttles (
  id TEXT PRIMARY KEY,
  failures INTEGER NOT NULL,
  locked_until INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX auth_throttles_expires ON auth_throttles(expires_at);

-- secret: encrypted by the app and bound to the user. enabled_at NULL: set up but not confirmed with a code yet.
-- last_step: the time step of the last accepted code, so a code works once.
CREATE TABLE user_two_factor (
  user_id TEXT PRIMARY KEY,
  secret TEXT NOT NULL,
  last_step INTEGER NOT NULL,
  enabled_at INTEGER,
  created_at INTEGER NOT NULL
);

-- code_hash: HMAC of a recovery code. A used code is deleted.
CREATE TABLE user_recovery_codes (
  user_id TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  PRIMARY KEY (user_id, code_hash)
);

-- A login whose password was right and whose code is still missing. id: SHA-256 of the token the browser holds.
CREATE TABLE login_challenges (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX login_challenges_user ON login_challenges(user_id);
CREATE INDEX login_challenges_expires ON login_challenges(expires_at);
