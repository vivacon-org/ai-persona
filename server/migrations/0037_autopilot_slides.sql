-- The pictures and clips of a post, one after another: a trend with several pictures becomes a carousel.
-- slides: JSON list. slide: the place in it that is worked on.
ALTER TABLE autopilot_runs ADD COLUMN slides TEXT NOT NULL DEFAULT '[]';
ALTER TABLE autopilot_runs ADD COLUMN slide INTEGER NOT NULL DEFAULT 0;
-- Runs from before have one slide: still open, or finished with the picture or clip of their post.
UPDATE autopilot_runs SET slides = json_array(json_object('index', 0, 'media', media))
WHERE candidate_id IS NOT NULL AND step <> 'post';
UPDATE autopilot_runs SET problems = '[]', slides = json_array(json_object(
  'index', 0, 'media', media, 'resultId', COALESCE(video_id, image_id),
  'score', score, 'problems', json(problems), 'watermark', watermark))
WHERE candidate_id IS NOT NULL AND step = 'post';
