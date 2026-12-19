-- Store thumbnail URL on social_posts so dashboard reads are 100% DB-backed (no live API call on view).
ALTER TABLE social_posts ADD COLUMN thumbnail_url TEXT;

CREATE INDEX IF NOT EXISTS social_posts_platform_published
  ON social_posts(platform, published_at DESC, post_id);
