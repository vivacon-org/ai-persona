-- Migration number: 0039 	 2026-12-25T06:00:00.000Z
-- 1 = the network gave no clear answer, so the post may be online. The user says whether it is before it can be sent again.
ALTER TABLE studio_publication_targets ADD COLUMN unconfirmed INTEGER NOT NULL DEFAULT 0;
