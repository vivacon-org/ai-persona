-- Make hashtag_quota platform-agnostic: rename Instagram-specific ig_id to external_id.
ALTER TABLE hashtag_quota RENAME COLUMN ig_id TO external_id;
