-- Migration number: 0023 	 2026-12-22T03:00:00.000Z
-- Persona tab: pictures and clips that illustrate the character, and reusable style presets.
-- Both are small lists the owner edits by hand. The app caps them on write (PERSONA_LIMITS), so they need no prune.
-- IF NOT EXISTS / OR IGNORE: a local database that ran the first draft of this migration (as 0010) already has them.
CREATE TABLE IF NOT EXISTS persona_media (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  file TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  is_reference INTEGER NOT NULL DEFAULT 0,
  width INTEGER,
  height INTEGER,
  bytes INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS style_presets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  emoji TEXT NOT NULL DEFAULT '',
  mood TEXT NOT NULL DEFAULT '',
  wardrobe TEXT NOT NULL DEFAULT '',
  setting TEXT NOT NULL DEFAULT '',
  camera TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

-- Starter presets. They are ordinary rows: edit or delete them in the Persona tab.
INSERT OR IGNORE INTO style_presets (id, name, emoji, mood, wardrobe, setting, camera, created_at) VALUES
  ('starter-cozy', 'Cozy', '☕', 'soft, warm and unhurried, a quiet moment at home', 'oversized knitwear or soft loungewear, thick socks, hair loosely tied', 'at home: a sofa with a blanket, rumpled bed linen or a window seat, a mug nearby', 'warm lamp light or soft window light, close and casual framing', 1),
  ('starter-joyful', 'Joyful', '🌞', 'bright and playful, a genuine laugh caught mid-moment', 'a colorful sundress or light denim, simple jewelry', 'outdoors on a sunny day: a street market, a park or a beach promenade', 'bright daylight, a candid shot taken by a friend, a little motion is fine', 2),
  ('starter-action', 'Action', '⚡', 'energetic and focused, caught in the middle of a movement', 'fitted activewear and sneakers, hair in a ponytail', 'a gym, a running track, a hiking trail or a skate park', 'dynamic angle, slight motion blur allowed, natural light', 3),
  ('starter-unconventional', 'Unconventional', '🌀', 'quirky and unexpected, playful confidence', 'mismatched layers, bold thrifted pieces, one unusual accessory', 'an everyday place nobody poses in: a laundromat, a supermarket aisle, a parking garage roof', 'off-center framing, direct phone flash, a slightly odd angle', 4),
  ('starter-glam-night', 'Glam night', '✨', 'confident and alluring, a night out', 'a satin slip dress or a fitted evening look, heels, delicate jewelry', 'a rooftop bar, a hotel lobby or a city street at night', 'direct phone flash or neon light, dark background with city lights', 5),
  ('starter-golden-travel', 'Golden hour travel', '🌅', 'relaxed wanderlust, at ease in a new place', 'linen or a light summer dress, sunglasses pushed into the hair', 'an old-town street, a seaside terrace or a viewpoint over the sea', 'low warm sun from the side, taken by a friend on a phone', 6),
  ('starter-street', 'Street style', '🧥', 'cool and effortless, on the way somewhere', 'an oversized blazer or leather jacket, denim, sneakers or boots', 'a crosswalk, a cafe front or a metro entrance', 'overcast daylight, full-body shot from a few steps away', 7),
  ('starter-soft-morning', 'Soft morning', '🌿', 'fresh, quiet and minimal, just woke up', 'a simple white tee or an oversized shirt, bare-faced look', 'a kitchen counter or a small balcony with coffee', 'pale morning window light, soft shadows', 8);

-- The style preset a Studio prompt was written with (NULL: none). Image generation uses it when no other is chosen.
ALTER TABLE studio_idea_slides ADD COLUMN preset_id TEXT;
