-- Snapshots the ranking can never use again (see SqlitePostRepo.addSnapshot). 1800000 ms = RATE_GAP_MS in scoring.ts. No semicolons in comments: the Mac splits statements on them.
DELETE FROM snapshots WHERE at < (SELECT MAX(s2.at) FROM snapshots s2 WHERE s2.post_id = snapshots.post_id
  AND s2.at <= (SELECT MAX(s3.at) FROM snapshots s3 WHERE s3.post_id = snapshots.post_id) - 1800000);
