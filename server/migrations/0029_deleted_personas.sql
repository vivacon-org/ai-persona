-- Migration number: 0029 	 2026-12-23T19:00:00.000Z
-- Personas the user deleted. Work that was already running can still write a row or a file for one, and deleting its
-- files can fail half way: the hourly job deletes everything of these again for a day, then forgets them.
CREATE TABLE deleted_tenants (
  tenant_id TEXT PRIMARY KEY,
  deleted_at INTEGER NOT NULL
);
