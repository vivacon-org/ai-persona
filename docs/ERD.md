# Database ERD

> Keep this file in sync whenever a new migration is added under `server/migrations/` (see `AGENTS.md`).
> Last synced with migration: `0023_persona_library.sql`.

Renders natively in VS Code / Antigravity Markdown Preview and GitHub via Mermaid `erDiagram`.

```mermaid
erDiagram
    trend_sources ||--o{ trend_source_stats : "tracks followers"
    trend_sources ||--o{ trend_posts : "fetches"
    trend_posts ||--o{ trend_post_snapshots : "tracks engagement"
    trend_posts ||--o{ studio_ideas : "picked as idea"
    studio_ideas ||--o{ studio_idea_slides : "has slides"
    studio_ideas ||--o{ studio_idea_assets : "produces media"
    studio_publications ||--o{ studio_publication_assets : "orders media/carousel"
    studio_idea_assets ||--o{ studio_publication_assets : "used in"
    studio_publications ||--o{ studio_publication_targets : "targets platform"
    studio_publications ||--o{ social_posts : "publishes (nullable link)"
    social_posts ||--o{ social_post_metrics : "records metrics"
    style_presets |o--o{ studio_idea_slides : "styles prompt"

    trend_sources {
        TEXT id PK
        TEXT kind
        TEXT name
        INTEGER active
        INTEGER added_at
        INTEGER last_fetched_at
        TEXT last_error
        TEXT next_cursor
    }

    trend_source_stats {
        TEXT source_id PK
        INTEGER at PK
        INTEGER followers
    }

    trend_posts {
        TEXT id PK
        TEXT source_id
        TEXT username
        TEXT permalink
        TEXT media_type
        TEXT product_type
        TEXT caption
        INTEGER posted_at
        TEXT media
        INTEGER likes
        INTEGER comments
        INTEGER first_seen_at
        INTEGER last_seen_at
        TEXT status
    }

    trend_post_snapshots {
        TEXT post_id PK
        INTEGER at PK
        INTEGER likes
        INTEGER comments
    }

    hashtag_quota {
        TEXT platform PK
        TEXT name PK
        TEXT external_id
        INTEGER created_at
        INTEGER used_at
    }

    persona_media {
        TEXT id PK
        TEXT kind "image (uploads are images only)"
        TEXT file "media store key under persona/"
        TEXT note
        INTEGER is_reference "1: pinned identity reference (4 at most)"
        INTEGER width
        INTEGER height
        INTEGER bytes
        INTEGER created_at
    }

    style_presets {
        TEXT id PK
        TEXT name
        TEXT emoji
        TEXT mood
        TEXT wardrobe
        TEXT setting
        TEXT camera
        INTEGER created_at
    }

    studio_ideas {
        TEXT id PK
        TEXT post_id
        INTEGER media_index
        TEXT status
        TEXT error
        INTEGER created_at
    }

    studio_idea_slides {
        TEXT idea_id PK
        INTEGER media_index PK
        TEXT media_type
        TEXT url
        TEXT thumbnail_url
        TEXT prompt_kind
        TEXT prompt
        TEXT scene_description
        TEXT post_copy_draft
        INTEGER generated_at
        TEXT preset_id "nullable, style_presets.id (no FK: a deleted preset leaves it dangling)"
    }

    studio_idea_assets {
        TEXT id PK
        TEXT candidate_id "nullable FK to studio_ideas.id"
        TEXT file
        TEXT status
        INTEGER created_at
        INTEGER media_index
        INTEGER width
        INTEGER height
        INTEGER bytes
        INTEGER status_at
    }

    studio_publications {
        TEXT id PK
        TEXT caption
        TEXT hashtags "JSON string[]"
        TEXT alt_text
        TEXT location_id
        TEXT collaborators "JSON string[]"
        TEXT mode "now | schedule | manual"
        TEXT format "photo | reel | story | carousel"
        TEXT status
        INTEGER scheduled_at
        INTEGER published_at
        INTEGER created_at
        INTEGER updated_at
        TEXT platform_extra "nullable JSON"
        INTEGER version "optimistic-lock token, bumped on every write"
    }

    studio_publication_assets {
        TEXT publication_id PK
        INTEGER position PK "0..N carousel order"
        TEXT asset_id "FK to studio_idea_assets.id"
    }

    studio_publication_targets {
        TEXT publication_id PK
        TEXT platform PK
        INTEGER ok "NULL pending | 1 ok | 0 failed"
        TEXT external_post_id
        TEXT permalink
        TEXT error
        TEXT extra "nullable JSON"
    }

    social_posts {
        TEXT platform PK
        TEXT post_id PK
        TEXT publication_id "nullable FK to studio_publications.id"
        TEXT permalink
        TEXT title
        TEXT thumbnail_url
        INTEGER published_at
        INTEGER first_seen_at
        INTEGER last_seen_at
    }

    social_post_metrics {
        TEXT platform PK
        TEXT post_id PK
        INTEGER bucket PK
        TEXT source PK "analytics | insights_job"
        INTEGER at
        TEXT publication_id
        INTEGER reach
        INTEGER likes
        INTEGER comments
        INTEGER saved
        INTEGER shares
        INTEGER views
        INTEGER reactions
        TEXT extra
        TEXT error
    }

    api_calls {
        TEXT model
        INTEGER at
    }

    settings {
        TEXT key PK
        TEXT value
        INTEGER updated_at
    }

    logs {
        INTEGER at
        TEXT level
        TEXT msg
        TEXT data
    }
```

## Indexes

| Table | Index | Columns / Filter | Purpose |
| --- | --- | --- | --- |
| `api_calls` | `api_calls_model_at` | `(model, at)` | Per-model rate-limit lookups (`count`, `oldestSince`) |
| `api_calls` | `api_calls_at` | `(at)` | `countAll(since)` and `prune(before)` |
| `trend_sources` | `trend_sources_kind_name` | `(kind, name)` | `SourceRepoImpl.list()` sort |
| `trend_source_stats` | `trend_source_stats_at` | `(at)` | Follower history pruning |
| `trend_posts` | `trend_posts_first_seen` | `(first_seen_at)` | `listSince` and `snapshotsSince` join |
| `trend_posts` | `trend_posts_status_source` | `(status, source_id)` | Trend filtering & `clearNew` |
| `trend_posts` | `trend_posts_posted_at` | `(posted_at)` | Pruning old trend posts |
| `studio_ideas` | `studio_ideas_created_at` | `(created_at DESC, id)` | `CandidateRepoImpl.list()` join order |
| `studio_idea_slides` | `studio_idea_slides_prompt_kind` | `(prompt_kind) WHERE prompt_kind IS NOT NULL` | Filter generated slides by image/video |
| `studio_idea_assets` | `studio_idea_assets_created_at` | `(created_at DESC, id)` | `ResultRepoImpl.list()` sort |
| `studio_idea_assets` | `studio_idea_assets_candidate` | `(candidate_id, created_at DESC, id)` | `ResultRepoImpl.listByCandidates()` (Studio ideas list, discard check) |
| `studio_publications` | `studio_publications_created_at` | `(created_at DESC, id)` | `PublicationRepoImpl.list()` sort |
| `studio_publications` | `studio_publications_status_scheduled` | `(status, scheduled_at)` | Every-minute cron due check (`dueScheduledIds`, `hasDueOrStale`) |
| `studio_publications` | `studio_publications_status_updated` | `(status, updated_at)` | Every-minute cron stale-publishing check (`findStalePublishing`, `hasDueOrStale`) |
| `studio_publication_assets` | `sqlite_autoindex_studio_publication_assets_1` | `(publication_id, position)` | `assetIds()` join from publication to its media |
| `studio_publication_assets` | `studio_publication_assets_asset` | `(asset_id)` | Reverse lookup from asset/idea to publications |
| `social_posts` | `social_posts_publication` | `(publication_id) WHERE publication_id IS NOT NULL` | Find social posts created by Studio |
| `social_posts` | `social_posts_platform_published` | `(platform, published_at DESC, post_id)` | DB-only dashboard feed paging |
| `social_post_metrics` | `social_post_metrics_publication` | `(publication_id, at) WHERE publication_id IS NOT NULL` | Per-publication metric history |
| `social_post_metrics` | `social_post_metrics_insights` | `(publication_id, at, post_id) WHERE source = 'insights_job'` | `MetricsRepoImpl.list()` without sort |
| `social_post_metrics` | `social_post_metrics_analytics_at` | `(at) WHERE source = 'analytics'` | `AnalyticsRepo.prune()` |
| `logs` | `logs_at` | `(at)` | Log listing & pruning |

## Retention & Query Rules

- **Pruned hourly (`housekeeping` in `server/src/app/build.ts`):** `logs` (7 d), `api_calls` (2 d), `trend_source_stats` (8 d, keeping newest older baseline), `social_post_metrics` **only** where `source = 'analytics'` (90 d), `trend_posts` / `trend_post_snapshots` (trimmed on write & pruned by age).
- **Kept indefinitely:** `trend_sources`, `studio_ideas`, `studio_idea_slides`, `studio_idea_assets` in use, `studio_publications`, `social_posts`, `social_post_metrics` where `source = 'insights_job'`, `hashtag_quota` (<= 30 / 7 d), `settings`, and `persona_media` / `style_presets` (hand-made lists capped on write by `PERSONA_LIMITS`: 24 media, 30 presets).
- **Single-query joins & explicit columns:** prefer `JOIN` + explicit column lists over `SELECT *` or N+1 queries.
