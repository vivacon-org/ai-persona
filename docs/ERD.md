# Database ERD

> Keep this file in sync whenever a new migration is added under `server/migrations/` (see `AGENTS.md`).
> Last synced with migration: `0029_deleted_personas.sql`.

Renders natively in the VS Code Markdown Preview and GitHub via Mermaid `erDiagram`.

```mermaid
erDiagram
    users ||--o{ tenants : "owns (each tenant is a persona)"
    tenants |o--o{ users : "opened last by"
    users ||--o{ sessions : "logs in"
    users ||--o{ password_resets : "asks to reset"
    tenants ||--o{ tenant_keys : "owns API keys (encrypted)"
    tenants ||--o{ tenant_integrations : "turns plugins on or off"
    tenants ||--o{ tenant_feature_providers : "chooses providers"
    tenants ||--o{ webhook_accounts : "linked by OAuth, gets events"
    tenants ||--o{ inbox_items : "comments and mentions"
    tenants ||--o{ trend_sources : "scopes every data table by tenant_id"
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

    tenants {
        TEXT id PK "'owner' for the data that existed before 0024, else t_..."
        TEXT user_id "FK to users.id; NULL for 'owner' until its account is made"
        TEXT name "the persona's name"
        INTEGER keys_version "bumped on every key change: rebuilds the tenant's container"
        INTEGER created_at
    }

    deleted_tenants {
        TEXT tenant_id PK "a deleted persona: its data is deleted again hourly for a day"
        INTEGER deleted_at
    }

    users {
        TEXT id PK
        TEXT tenant_id "FK to tenants.id: the persona login opens (last used)"
        TEXT email UK "lower-cased"
        TEXT password_hash "PBKDF2-SHA256"
        INTEGER failed_logins
        INTEGER locked_until
        INTEGER created_at
        INTEGER updated_at
    }

    sessions {
        TEXT id PK "SHA-256 of the cookie token (the token itself is never stored)"
        TEXT user_id "FK to users.id"
        TEXT tenant_id "FK to tenants.id"
        INTEGER created_at
        INTEGER expires_at
        TEXT user_agent
    }

    password_resets {
        TEXT id PK "SHA-256 of the emailed token"
        TEXT user_id "FK to users.id"
        INTEGER created_at
        INTEGER expires_at "30 min"
        INTEGER used_at "set once: a link works one time"
    }

    tenant_keys {
        TEXT tenant_id PK "FK to tenants.id"
        TEXT name PK "META_ACCESS_TOKEN, GEMINI_API_KEY, ..."
        TEXT value "AES-256-GCM v1.iv.ciphertext, bound to tenant and name"
        INTEGER updated_at
    }

    tenant_integrations {
        TEXT tenant_id PK "FK to tenants.id"
        TEXT plugin_id PK "meta, youtube, tiktok, gemini, cloudflare (plugins/registry.ts)"
        INTEGER enabled "0 = off; no row = on"
        INTEGER updated_at
    }

    tenant_feature_providers {
        TEXT tenant_id PK "FK to tenants.id"
        TEXT feature PK "text-ai, image-ai, trends, publish, analytics, inbox (app/feature-catalog.ts)"
        TEXT plugin_id PK
        INTEGER used "1 = the chosen provider; 0 = left out; no rows = automatic"
        INTEGER updated_at
    }

    webhook_accounts {
        TEXT tenant_id PK "FK to tenants.id"
        TEXT plugin_id PK "meta"
        TEXT account_id PK "Facebook Page or Instagram account id, proven by OAuth"
        INTEGER live "1 = the provider accepted the subscription"
        INTEGER updated_at
    }

    inbox_items {
        TEXT tenant_id PK "FK to tenants.id"
        TEXT id PK "platform:external_id"
        TEXT platform "instagram, facebook, youtube"
        TEXT kind "comment, mention"
        TEXT external_id
        TEXT parent_id "the comment it answers"
        TEXT post_id "the network's post id"
        TEXT permalink
        TEXT author
        TEXT text "empty until the next sync for a mention"
        TEXT intent "lead, question, spam, other"
        TEXT status "open, sending, done, hidden"
        TEXT draft "AI suggestion or unsent reply"
        TEXT reply_text
        TEXT reply_id
        TEXT error "why the last reply failed"
        INTEGER received_at
        INTEGER updated_at
    }

    trend_sources {
        TEXT tenant_id PK "FK to tenants.id"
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
        TEXT tenant_id PK "FK to tenants.id"
        TEXT source_id PK
        INTEGER at PK
        INTEGER followers
    }

    trend_posts {
        TEXT tenant_id PK "FK to tenants.id"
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
        TEXT tenant_id PK "FK to tenants.id"
        TEXT post_id PK
        INTEGER at PK
        INTEGER likes
        INTEGER comments
    }

    hashtag_quota {
        TEXT tenant_id PK "FK to tenants.id"
        TEXT platform PK
        TEXT name PK
        TEXT external_id
        INTEGER created_at
        INTEGER used_at
    }

    persona_media {
        TEXT tenant_id PK "FK to tenants.id"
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
        TEXT tenant_id PK "FK to tenants.id"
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
        TEXT tenant_id PK "FK to tenants.id"
        TEXT id PK
        TEXT post_id
        INTEGER media_index
        TEXT status
        TEXT error
        INTEGER created_at
    }

    studio_idea_slides {
        TEXT tenant_id PK "FK to tenants.id"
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
        TEXT tenant_id PK "FK to tenants.id"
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
        TEXT tenant_id PK "FK to tenants.id"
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
        TEXT tenant_id PK "FK to tenants.id"
        TEXT publication_id PK
        INTEGER position PK "0..N carousel order"
        TEXT asset_id "FK to studio_idea_assets.id"
    }

    studio_publication_targets {
        TEXT tenant_id PK "FK to tenants.id"
        TEXT publication_id PK
        TEXT platform PK
        INTEGER ok "NULL pending | 1 ok | 0 failed"
        TEXT external_post_id
        TEXT permalink
        TEXT error
        TEXT extra "nullable JSON"
    }

    social_posts {
        TEXT tenant_id PK "FK to tenants.id"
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
        TEXT tenant_id PK "FK to tenants.id"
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
        TEXT tenant_id "FK to tenants.id"
        TEXT model
        INTEGER at
    }

    settings {
        TEXT tenant_id PK "FK to tenants.id"
        TEXT key PK
        TEXT value
        INTEGER updated_at
    }

    logs {
        TEXT tenant_id "nullable: NULL for platform lines (cron, sign-up, mail)"
        INTEGER at
        TEXT level
        TEXT msg
        TEXT data
    }
```

## Indexes

| Table                       | Index                                          | Columns / Filter                                                         | Purpose                                                                                    |
| --------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| `api_calls`                 | `api_calls_model_at`                           | `(tenant_id, model, at)`                                                 | Per-model rate-limit lookups (`count`, `oldestSince`)                                      |
| `api_calls`                 | `api_calls_at`                                 | `(tenant_id, at)`                                                        | `countAll(since)` and `prune(before)`                                                      |
| `trend_sources`             | `trend_sources_kind_name`                      | `(tenant_id, kind, name, id)`                                            | `SourceRepoImpl.list()` sort                                                               |
| `trend_source_stats`        | `trend_source_stats_at`                        | `(tenant_id, at)`                                                        | Follower history pruning                                                                   |
| `trend_posts`               | `trend_posts_first_seen`                       | `(tenant_id, first_seen_at)`                                             | `listSince` and `snapshotsSince` join                                                      |
| `trend_posts`               | `trend_posts_status_source`                    | `(tenant_id, status, source_id)`                                         | Trend filtering & `clearNew`                                                               |
| `trend_posts`               | `trend_posts_posted_at`                        | `(tenant_id, posted_at)`                                                 | Pruning old trend posts                                                                    |
| `studio_ideas`              | `studio_ideas_created_at`                      | `(tenant_id, created_at DESC, id)`                                       | `CandidateRepoImpl.list()` join order                                                      |
| `studio_idea_slides`        | `studio_idea_slides_prompt_kind`               | `(tenant_id, prompt_kind) WHERE prompt_kind IS NOT NULL`                 | Filter generated slides by image/video                                                     |
| `studio_idea_assets`        | `studio_idea_assets_created_at`                | `(tenant_id, created_at DESC, id)`                                       | `ResultRepoImpl.list()` sort                                                               |
| `studio_idea_assets`        | `studio_idea_assets_candidate`                 | `(tenant_id, candidate_id, created_at DESC, id)`                         | `ResultRepoImpl.listByCandidates()` (Studio ideas list, discard check)                     |
| `studio_publications`       | `studio_publications_created_at`               | `(tenant_id, created_at DESC, id)`                                       | `PublicationRepoImpl.list()` sort                                                          |
| `studio_publications`       | `studio_publications_status_scheduled`         | `(status, scheduled_at, tenant_id)`                                      | Every-minute cron: which tenants have due posts (`tenantsWithDuePublications`, index only) |
| `studio_publications`       | `studio_publications_status_updated`           | `(status, updated_at, tenant_id)`                                        | Every-minute cron: which tenants have stale publishing (index only)                        |
| `studio_publication_assets` | `sqlite_autoindex_studio_publication_assets_1` | `(tenant_id, publication_id, position)`                                  | `assetIds()` join from publication to its media                                            |
| `studio_publication_assets` | `studio_publication_assets_asset`              | `(tenant_id, asset_id)`                                                  | Reverse lookup from asset/idea to publications                                             |
| `social_posts`              | `social_posts_publication`                     | `(tenant_id, publication_id) WHERE publication_id IS NOT NULL`           | Find social posts created by Studio                                                        |
| `social_posts`              | `social_posts_platform_published`              | `(tenant_id, platform, published_at DESC, post_id)`                      | DB-only dashboard feed paging                                                              |
| `social_post_metrics`       | `social_post_metrics_publication`              | `(tenant_id, publication_id, at) WHERE publication_id IS NOT NULL`       | Per-publication metric history                                                             |
| `social_post_metrics`       | `social_post_metrics_insights`                 | `(tenant_id, publication_id, at, post_id) WHERE source = 'insights_job'` | `MetricsRepoImpl.list()` without sort                                                      |
| `social_post_metrics`       | `social_post_metrics_analytics_at`             | `(tenant_id, at) WHERE source = 'analytics'`                             | `AnalyticsRepo.prune()`                                                                    |
| `logs`                      | `logs_tenant_at`                               | `(tenant_id, at)`                                                        | A tenant's log listing                                                                     |
| `logs`                      | `logs_at`                                      | `(at)`                                                                   | Pruning all tenants' lines                                                                 |
| `tenants`                   | `tenants_user`                                 | `(user_id, created_at, id)`                                              | A user's personas; AI calls counted over them                                              |
| `users`                     | `users_email`                                  | `(email)` UNIQUE                                                         | Log in, sign up, forgot password                                                           |
| `users`                     | `users_tenant`                                 | `(tenant_id, id)`                                                        | Owner email lookup                                                                         |
| `sessions`                  | `sessions_user`                                | `(user_id, id)`                                                          | Log out other devices after a password change                                              |
| `sessions`                  | `sessions_expires`                             | `(expires_at)`                                                           | Pruning expired sessions                                                                   |
| `password_resets`           | `password_resets_user`                         | `(user_id, created_at DESC, id)`                                         | One reset email per minute                                                                 |
| `password_resets`           | `password_resets_expires`                      | `(expires_at)`                                                           | Pruning expired links                                                                      |
| `studio_publications`       | `studio_publications_tenant_status_scheduled`  | `(tenant_id, status, scheduled_at)`                                      | One tenant's due check (`dueScheduledIds`)                                                 |
| `studio_publications`       | `studio_publications_tenant_status_updated`    | `(tenant_id, status, updated_at)`                                        | One tenant's stale-publishing check                                                        |
| `inbox_items`               | `inbox_items_status`                           | `(tenant_id, status, received_at DESC, id)`                              | Inbox lists, badge count and mentions to fill in                                           |
| `inbox_items`               | `inbox_items_reply`                            | `(tenant_id, reply_id) WHERE reply_id IS NOT NULL`                       | Recognise our own replies in webhook events                                                |
| `inbox_items`               | `inbox_items_received`                         | `(tenant_id, received_at)`                                               | Pruning after 90 days                                                                      |
| `webhook_accounts`          | `webhook_accounts_account`                     | `(plugin_id, account_id, tenant_id)`                                     | Which tenants an event is for (index only, all tenants)                                    |

## Tenancy

- Every data table has `tenant_id` as the first column of its key, and every query filters on it (`server/test/unit/tenant-sql.test.ts` checks the SQL). The few queries that read all tenants (cron, housekeeping, `cf:migrate`) are marked `/* all tenants */`.
- Data from before 0024 belongs to the tenant `owner`, whose user is the old single account.
- Media keys: the owner's are unchanged; other tenants' are `<folder>/<tenant id>/<rest>` (`TenantMediaStore`).

## Retention & Query Rules

- **Pruned hourly:** platform housekeeping (`server/src/app/platform.ts`) prunes `logs` (7 d, all tenants), expired `sessions` and `password_resets`; each tenant's `housekeeping` (`server/src/app/build.ts`) prunes `api_calls` (2 d), `trend_source_stats` (8 d, keeping newest older baseline), `social_post_metrics` **only** where `source = 'analytics'` (90 d), `inbox_items` (90 d: other people's comments), `trend_posts` / `trend_post_snapshots` (trimmed on write & pruned by age).
- **Kept indefinitely:** `trend_sources`, `studio_ideas`, `studio_idea_slides`, `studio_idea_assets` in use, `studio_publications`, `social_posts`, `social_post_metrics` where `source = 'insights_job'`, `hashtag_quota` (<= 30 / 7 d), `settings`, `tenants`, `users`, `tenant_keys` (one row per key name), `tenant_integrations` (one row per plugin at most), `tenant_feature_providers` (one row per part and plugin at most), `webhook_accounts` (two rows per linked Page; deleted on Disconnect), and `persona_media` / `style_presets` (hand-made lists capped on write by `PERSONA_LIMITS`: 24 media, 30 presets).
- **Single-query joins & explicit columns:** prefer `JOIN` + explicit column lists over `SELECT *` or N+1 queries.
