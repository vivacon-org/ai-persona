# Database ERD

> Keep this file in sync whenever a new migration is added under `server/migrations/` (see `AGENTS.md`).
> Last synced with migration: `0039_unconfirmed_posts.sql`.

Renders natively in the VS Code Markdown Preview and GitHub via Mermaid `erDiagram`.

```mermaid
erDiagram
    users ||--o{ personas : "owns (isolated workspaces)"
    personas |o--o{ users : "opened last by"
    users ||--o{ sessions : "logs in"
    users ||--o{ password_resets : "asks to reset"
    users ||--o| user_two_factor : "authenticator app"
    users ||--o{ user_recovery_codes : "when the app is lost"
    users ||--o{ login_challenges : "still owes a code"
    personas ||--o{ persona_keys : "owns API keys (encrypted)"
    personas ||--o{ persona_integrations : "turns plugins on or off"
    personas ||--o{ persona_feature_providers : "chooses providers"
    personas ||--o{ webhook_accounts : "linked by OAuth, gets events"
    personas ||--o{ inbox_items : "comments and mentions"
    personas ||--o{ trend_sources : "scopes every data table by persona_id"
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
    personas ||--o{ media_files : "stored files and their size"
    personas ||--o{ offers : "earns with"
    personas ||--o| link_pages : "public page with the offers"
    offers ||--o{ offer_stats : "clicks per day"
    offers ||--o{ offer_earnings : "paid per month"
    offers |o--o{ studio_publications : "promoted by"
    personas ||--o{ autopilot_runs : "posts made by Autopilot"
    personas ||--o| browser_links : "extension in the user's browser"
    personas ||--o{ browser_jobs : "made in the user's browser"
    studio_ideas |o--o| autopilot_runs : "idea of the run"
    studio_publications |o--o| autopilot_runs : "draft of the run"
    personas ||--o{ watermark_items : "media list (Node only)"
    watermark_items ||--o{ watermark_attempts : "every run"

    personas {
        TEXT id PK "'owner' for the data that existed before 0024, else t_..."
        TEXT user_id "FK to users.id; NULL for 'owner' until its account is made"
        TEXT name "the persona's name"
        INTEGER keys_version "bumped on every key change: rebuilds the persona's container"
        INTEGER created_at
    }

    deleted_personas {
        TEXT persona_id PK "a deleted persona: its data is deleted again hourly for a day"
        INTEGER deleted_at
    }

    users {
        TEXT id PK
        TEXT persona_id "FK to personas.id: the persona login opens (last used)"
        TEXT email UK "lower-cased"
        TEXT password_hash "PBKDF2-SHA256"
        INTEGER failed_logins "unused since 0031 (auth_throttles)"
        INTEGER locked_until "unused since 0031 (auth_throttles)"
        INTEGER created_at
        INTEGER updated_at
    }

    sessions {
        TEXT id PK "SHA-256 of the cookie token (the token itself is never stored)"
        TEXT user_id "FK to users.id"
        TEXT persona_id "FK to personas.id"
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

    user_two_factor {
        TEXT user_id PK "FK to users.id"
        TEXT secret "TOTP secret, AES-256-GCM, bound to the user"
        INTEGER last_step "time step of the last accepted code: a code works once"
        INTEGER enabled_at "NULL: set up, first code not entered yet"
        INTEGER created_at
    }

    user_recovery_codes {
        TEXT user_id PK "FK to users.id"
        TEXT code_hash PK "HMAC of the code; the row is deleted when it is used"
    }

    login_challenges {
        TEXT id PK "SHA-256 of the token the browser holds between password and code"
        TEXT user_id "FK to users.id"
        INTEGER expires_at "10 min"
    }

    auth_throttles {
        TEXT id PK "HMAC of what is counted: account, network or user"
        INTEGER failures "attempts so far"
        INTEGER locked_until "0 when not locked"
        INTEGER expires_at "then the count starts again"
    }

    persona_keys {
        TEXT persona_id PK "FK to personas.id"
        TEXT name PK "META_ACCESS_TOKEN, GEMINI_API_KEY, ..."
        TEXT value "AES-256-GCM v1.iv.ciphertext, bound to persona and name"
        INTEGER updated_at
    }

    persona_integrations {
        TEXT persona_id PK "FK to personas.id"
        TEXT plugin_id PK "meta, youtube, tiktok, gemini, cloudflare (plugins/registry.ts)"
        INTEGER enabled "0 = off; no row = on"
        INTEGER updated_at
    }

    persona_feature_providers {
        TEXT persona_id PK "FK to personas.id"
        TEXT feature PK "text-ai, image-ai, video-ai, trends, publish, analytics, inbox (app/feature-catalog.ts)"
        TEXT plugin_id PK
        INTEGER used "1 = the chosen provider; 0 = left out; no rows = automatic"
        INTEGER updated_at
    }

    webhook_accounts {
        TEXT persona_id PK "FK to personas.id"
        TEXT plugin_id PK "meta"
        TEXT account_id PK "Facebook Page or Instagram account id, proven by OAuth"
        INTEGER live "1 = the provider accepted the subscription"
        INTEGER updated_at
    }

    inbox_items {
        TEXT persona_id PK "FK to personas.id"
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
        TEXT persona_id PK "FK to personas.id"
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
        TEXT persona_id PK "FK to personas.id"
        TEXT source_id PK
        INTEGER at PK
        INTEGER followers
    }

    trend_posts {
        TEXT persona_id PK "FK to personas.id"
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
        TEXT persona_id PK "FK to personas.id"
        TEXT post_id PK
        INTEGER at PK
        INTEGER likes
        INTEGER comments
    }

    hashtag_quota {
        TEXT persona_id PK "FK to personas.id"
        TEXT platform PK
        TEXT name PK
        TEXT external_id
        INTEGER created_at
        INTEGER used_at
    }

    character_media {
        TEXT persona_id PK "FK to personas.id"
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

    media_files {
        TEXT persona_id PK "FK to personas.id"
        TEXT file PK "media store key, as in studio_idea_assets.file and character_media.file"
        INTEGER bytes "counts for the account's storage limit; written by MeteredMediaStore"
        INTEGER created_at
    }

    style_presets {
        TEXT persona_id PK "FK to personas.id"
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
        TEXT persona_id PK "FK to personas.id"
        TEXT id PK
        TEXT post_id
        INTEGER media_index
        TEXT status
        TEXT error
        INTEGER created_at
    }

    studio_idea_slides {
        TEXT persona_id PK "FK to personas.id"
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
        TEXT persona_id PK "FK to personas.id"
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
        TEXT persona_id PK "FK to personas.id"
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
        INTEGER ai_label "1 (default): tell the network that it is AI-generated"
        INTEGER paid_partnership "1: tell the network that somebody pays for it"
        TEXT offer_id "nullable, offers.id (no FK: a deleted offer leaves it dangling)"
    }

    offers {
        TEXT persona_id PK "FK to personas.id"
        TEXT id PK
        TEXT kind "affiliate | sponsored | own"
        TEXT title
        TEXT url "https only"
        TEXT details "facts the caption AI may use"
        TEXT code
        INTEGER shown "1: on the public page"
        INTEGER created_at
        INTEGER updated_at
    }

    link_pages {
        TEXT persona_id PK "FK to personas.id"
        TEXT handle UK "address of the page: /p/<handle>"
        TEXT title
        TEXT bio
        INTEGER published "0: the address answers 404"
        INTEGER updated_at
    }

    offer_stats {
        TEXT persona_id PK "FK to personas.id"
        TEXT day PK "YYYY-MM-DD, UTC"
        TEXT offer_id PK "'' counts views of the page"
        INTEGER hits "no visitor data"
    }

    offer_earnings {
        TEXT persona_id PK "FK to personas.id"
        TEXT offer_id PK "offers.id"
        TEXT month PK "YYYY-MM"
        TEXT currency PK
        INTEGER amount "hundredths; typed in by the user"
    }

    autopilot_runs {
        TEXT persona_id PK "FK to personas.id"
        TEXT id PK
        INTEGER slot_at "when the post is meant to go out"
        TEXT media "photo | video"
        TEXT status "preparing | review | approved | rejected | failed"
        TEXT step "next while preparing: trends, idea, image, watermark, check, video, video_check, post"
        TEXT candidate_id "nullable, studio_ideas.id"
        TEXT image_id "best picture so far, studio_idea_assets.id"
        TEXT draft_id "picture waiting for its check"
        TEXT video_id "clip made from image_id"
        TEXT publication_id "nullable, studio_publications.id"
        INTEGER tries "pictures made"
        INTEGER failures "3 = failed"
        INTEGER score "0 to 100 from the quality check"
        TEXT problems "JSON string[]"
        TEXT note "the user's wish for another try"
        TEXT error
        INTEGER lease_until "above 0 while a step runs"
        INTEGER manual "1 = started with Make a post now"
        TEXT watermark "none | removed | failed, NULL when the step did not run"
        TEXT slides "JSON, one entry per picture or clip of the post: index, media, resultId, ownId, score, problems, watermark; [] until there is an idea"
        INTEGER slide "place in slides that is worked on; image_id to problems are about it"
        INTEGER created_at
        INTEGER updated_at
    }

    browser_links {
        TEXT persona_id PK "FK to personas.id"
        TEXT key_hash "SHA-256 of the extension's key, unique"
        INTEGER seen_at "last time a tab asked for work, 0 = never"
        TEXT paused "why no job starts, NULL while it works"
        INTEGER created_at
    }

    browser_jobs {
        TEXT persona_id PK "FK to personas.id"
        TEXT id PK
        TEXT request_key "SHA-256 of the order: the same order gets the same job"
        TEXT kind "image | video"
        TEXT prompt
        INTEGER tall "1 = 9:16 picture"
        TEXT pictures "JSON: file, name, mimeType of each picture under frames/"
        TEXT status "queued | running | done | taken | failed | cancelled"
        TEXT error
        TEXT worker "tab that took it"
        TEXT output_file "under frames/, until the app has taken it"
        TEXT output_type
        INTEGER width
        INTEGER height
        INTEGER created_at
        INTEGER updated_at "when it got its status"
    }

    studio_publication_assets {
        TEXT persona_id PK "FK to personas.id"
        TEXT publication_id PK
        INTEGER position PK "0..N carousel order"
        TEXT asset_id "FK to studio_idea_assets.id"
    }

    studio_publication_targets {
        TEXT persona_id PK "FK to personas.id"
        TEXT publication_id PK
        TEXT platform PK
        INTEGER ok "NULL pending | 1 ok | 0 failed"
        TEXT external_post_id
        TEXT permalink
        TEXT error
        INTEGER unconfirmed "1 = no clear answer came back, the post may be online"
        TEXT extra "nullable JSON"
    }

    social_posts {
        TEXT persona_id PK "FK to personas.id"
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
        TEXT persona_id PK "FK to personas.id"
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
        TEXT persona_id "FK to personas.id"
        TEXT model
        INTEGER at
    }

    settings {
        TEXT persona_id PK "FK to personas.id"
        TEXT key PK
        TEXT value
        INTEGER updated_at
    }

    watermark_items {
        TEXT persona_id PK "FK to personas.id"
        TEXT id PK "also the name of its folders in web-data/watermark"
        TEXT mode "general | custom"
        INTEGER position "order of the list"
        TEXT name
        TEXT kind "image | video"
        TEXT mime
        INTEGER bytes
        INTEGER width
        INTEGER height
        REAL duration_sec
        INTEGER created_at
        INTEGER removed_at "off the list, files deleted; kept for the history"
    }

    watermark_attempts {
        TEXT persona_id PK "FK to personas.id"
        TEXT id PK
        TEXT item_id "FK to watermark_items.id"
        TEXT mode "general | custom"
        TEXT status "running | completed | failed | cancelled"
        TEXT model
        TEXT script_id
        INTEGER script_version
        INTEGER started_at
        INTEGER finished_at
        INTEGER saved_at "last write while running: the end time after a crash"
        TEXT phase
        TEXT error
        TEXT result_name
        TEXT result_mime
        INTEGER result_bytes
        TEXT details "JSON: script exported or prepared by the attempt"
        TEXT logs "JSON array, last 5,000 lines"
    }

    logs {
        TEXT persona_id "nullable: NULL for platform lines (cron, sign-up, mail)"
        INTEGER at
        TEXT level
        TEXT msg
        TEXT data
    }
```

## Indexes

| Table                       | Index                                          | Columns / Filter                                                          | Purpose                                                                                      |
| --------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `api_calls`                 | `api_calls_model_at`                           | `(persona_id, model, at)`                                                 | Per-model rate-limit lookups (`count`, `oldestSince`)                                        |
| `api_calls`                 | `api_calls_at`                                 | `(persona_id, at)`                                                        | `countAll(since)` and `prune(before)`                                                        |
| `trend_sources`             | `trend_sources_kind_name`                      | `(persona_id, kind, name, id)`                                            | `SourceRepoImpl.list()` sort                                                                 |
| `trend_source_stats`        | `trend_source_stats_at`                        | `(persona_id, at)`                                                        | Follower history pruning                                                                     |
| `trend_posts`               | `trend_posts_first_seen`                       | `(persona_id, first_seen_at)`                                             | `listSince` and `snapshotsSince` join                                                        |
| `trend_posts`               | `trend_posts_status_source`                    | `(persona_id, status, source_id)`                                         | Trend filtering & `clearNew`                                                                 |
| `trend_posts`               | `trend_posts_posted_at`                        | `(persona_id, posted_at)`                                                 | Pruning old trend posts                                                                      |
| `studio_ideas`              | `studio_ideas_created_at`                      | `(persona_id, created_at DESC, id)`                                       | `CandidateRepoImpl.list()` join order                                                        |
| `studio_idea_slides`        | `studio_idea_slides_prompt_kind`               | `(persona_id, prompt_kind) WHERE prompt_kind IS NOT NULL`                 | Filter generated slides by image/video                                                       |
| `studio_idea_assets`        | `studio_idea_assets_created_at`                | `(persona_id, created_at DESC, id)`                                       | `ResultRepoImpl.list()` sort                                                                 |
| `studio_idea_assets`        | `studio_idea_assets_candidate`                 | `(persona_id, candidate_id, created_at DESC, id)`                         | `ResultRepoImpl.listByCandidates()` (Studio ideas list, discard check)                       |
| `studio_publications`       | `studio_publications_created_at`               | `(persona_id, created_at DESC, id)`                                       | `PublicationRepoImpl.list()` sort                                                            |
| `studio_publications`       | `studio_publications_status_scheduled`         | `(status, scheduled_at, persona_id)`                                      | Every-minute cron: which personas have due posts (`personasWithDuePublications`, index only) |
| `studio_publications`       | `studio_publications_status_updated`           | `(status, updated_at, persona_id)`                                        | Every-minute cron: which personas have stale publishing (index only)                         |
| `studio_publication_assets` | `sqlite_autoindex_studio_publication_assets_1` | `(persona_id, publication_id, position)`                                  | `assetIds()` join from publication to its media                                              |
| `studio_publication_assets` | `studio_publication_assets_asset`              | `(persona_id, asset_id)`                                                  | Reverse lookup from asset/idea to publications                                               |
| `social_posts`              | `social_posts_publication`                     | `(persona_id, publication_id) WHERE publication_id IS NOT NULL`           | Find social posts created by Studio                                                          |
| `social_posts`              | `social_posts_platform_published`              | `(persona_id, platform, published_at DESC, post_id)`                      | DB-only dashboard feed paging                                                                |
| `social_post_metrics`       | `social_post_metrics_publication`              | `(persona_id, publication_id, at) WHERE publication_id IS NOT NULL`       | Per-publication metric history                                                               |
| `social_post_metrics`       | `social_post_metrics_insights`                 | `(persona_id, publication_id, at, post_id) WHERE source = 'insights_job'` | `MetricsRepoImpl.list()` without sort                                                        |
| `social_post_metrics`       | `social_post_metrics_analytics_at`             | `(persona_id, at) WHERE source = 'analytics'`                             | `AnalyticsRepo.prune()`                                                                      |
| `logs`                      | `logs_persona_at`                              | `(persona_id, at)`                                                        | A persona's log listing                                                                      |
| `logs`                      | `logs_at`                                      | `(at)`                                                                    | Pruning all personas' lines                                                                  |
| `personas`                  | `personas_user`                                | `(user_id, created_at, id)`                                               | A user's personas; AI calls counted over them                                                |
| `users`                     | `users_email`                                  | `(email)` UNIQUE                                                          | Log in, sign up, forgot password                                                             |
| `users`                     | `users_persona`                                | `(persona_id, id)`                                                        | Owner email lookup                                                                           |
| `sessions`                  | `sessions_user`                                | `(user_id, id)`                                                           | Log out other devices after a password change                                                |
| `sessions`                  | `sessions_expires`                             | `(expires_at)`                                                            | Pruning expired sessions                                                                     |
| `password_resets`           | `password_resets_user`                         | `(user_id, created_at DESC, id)`                                          | One reset email per minute                                                                   |
| `password_resets`           | `password_resets_expires`                      | `(expires_at)`                                                            | Pruning expired links                                                                        |
| `login_challenges`          | `login_challenges_user`                        | `(user_id)`                                                               | Ending unfinished logins after a password change                                             |
| `login_challenges`          | `login_challenges_expires`                     | `(expires_at)`                                                            | Pruning unfinished logins                                                                    |
| `auth_throttles`            | `auth_throttles_expires`                       | `(expires_at)`                                                            | Pruning old attempt counts                                                                   |
| `studio_publications`       | `studio_publications_persona_status_scheduled` | `(persona_id, status, scheduled_at)`                                      | One persona's due check (`dueScheduledIds`)                                                  |
| `studio_publications`       | `studio_publications_persona_status_updated`   | `(persona_id, status, updated_at)`                                        | One persona's stale-publishing check                                                         |
| `inbox_items`               | `inbox_items_status`                           | `(persona_id, status, received_at DESC, id)`                              | Inbox lists, badge count and mentions to fill in                                             |
| `inbox_items`               | `inbox_items_reply`                            | `(persona_id, reply_id) WHERE reply_id IS NOT NULL`                       | Recognise our own replies in webhook events                                                  |
| `inbox_items`               | `inbox_items_received`                         | `(persona_id, received_at)`                                               | Pruning after 90 days                                                                        |
| `webhook_accounts`          | `webhook_accounts_account`                     | `(plugin_id, account_id, persona_id)`                                     | Which personas an event is for (index only, all personas)                                    |
| `character_media`           | `character_media_created_at`                   | `(persona_id, created_at, id)`                                            | Gallery order                                                                                |
| `character_media`           | `character_media_file`                         | `(persona_id, file)`                                                      | What a stored file belongs to (Settings → Storage)                                           |
| `studio_idea_assets`        | `studio_idea_assets_file`                      | `(persona_id, file)`                                                      | What a stored file belongs to (Settings → Storage)                                           |
| `media_files`               | `media_files_size`                             | `(persona_id, bytes DESC, file DESC)`                                     | Storage page, largest first; sum per persona                                                 |
| `style_presets`             | `style_presets_created_at`                     | `(persona_id, created_at, id)`                                            | Preset order                                                                                 |
| `link_pages`                | `link_pages_handle`                            | `(handle)` UNIQUE                                                         | The page of an address (all personas); one address, one persona                              |
| `autopilot_runs`            | `autopilot_runs_slot`                          | `(persona_id, slot_at)` UNIQUE `WHERE status IN (open)`                   | One open post per planned time, also when two copies of the app plan at once                 |
| `autopilot_runs`            | `autopilot_runs_status`                        | `(persona_id, status, slot_at, id)`                                       | Open and failed runs                                                                         |
| `autopilot_runs`            | `autopilot_runs_created`                       | `(persona_id, created_at, id)`                                            | Posts started in the last day, last media kind                                               |
| `browser_links`             | `browser_links_key`                            | `(key_hash)` UNIQUE                                                       | Whose key the extension sent (all personas)                                                  |
| `browser_jobs`              | `browser_jobs_open`                            | `(persona_id, request_key)` UNIQUE `WHERE status IN (open)`               | One open job per order, also when it is asked twice at once                                  |
| `browser_jobs`              | `browser_jobs_status`                          | `(persona_id, status, updated_at, id)`                                    | The next job, jobs to give up on                                                             |
| `watermark_items`           | `watermark_items_list`                         | `(persona_id, mode, position, id) WHERE removed_at IS NULL`               | The media list in its order                                                                  |
| `watermark_attempts`        | `watermark_attempts_history`                   | `(persona_id, mode, started_at DESC, id DESC)`                            | History pages, pruning                                                                       |
| `watermark_attempts`        | `watermark_attempts_item`                      | `(persona_id, item_id, started_at DESC, id DESC)`                         | Latest attempt of each item                                                                  |

## Personas and isolation

- Every data table has `persona_id` as the first column of its key, and every query filters on it (`server/test/unit/persona-sql.test.ts` checks the SQL). The few queries that read all personas (cron, housekeeping, `cf:migrate`) are marked `/* all personas */`.
- Data from before 0024 belongs to the persona `owner`, whose user is the old single account.
- Media keys: the owner's are unchanged; other personas' are `<folder>/<persona id>/<rest>` (`PersonaMediaStore`).

## Retention & Query Rules

- **Pruned hourly:** platform housekeeping (`server/src/app/platform.ts`) prunes `logs` (7 d, all personas), expired `sessions`, `password_resets`, `login_challenges` and `auth_throttles`, and `deleted_personas` (1 d, erasing what is left of each persona every hour until then); each persona's `housekeeping` (`server/src/app/build.ts`) prunes `api_calls` (2 d), `trend_source_stats` (8 d, keeping newest older baseline), `social_post_metrics` **only** where `source = 'analytics'` (90 d), `inbox_items` (90 d: other people's comments), `watermark_attempts` of media no longer on the list (365 d) and then their `watermark_items`, `media_files` under `frames/` with their files (1 d), `offer_stats` (400 d), `autopilot_runs` (90 d after their planned time), `browser_jobs` (2 d), `trend_posts` / `trend_post_snapshots` (trimmed on write & pruned by age).
- **Kept indefinitely:** `watermark_items` still on the list with their attempts, `trend_sources`, `studio_ideas`, `studio_idea_slides`, `studio_idea_assets` in use, `studio_publications`, `social_posts`, `social_post_metrics` where `source = 'insights_job'`, `hashtag_quota` (<= 30 / 7 d), `settings`, `personas`, `users`, `user_two_factor` (one row per user), `user_recovery_codes` (10 per user), `persona_keys` (one row per key name), `persona_integrations` (one row per plugin at most), `persona_feature_providers` (one row per part and plugin at most), `webhook_accounts` (two rows per linked Page; deleted on Disconnect), `browser_links` (one per persona; deleted on Disconnect), `media_files` (one row per stored file, limited by `STORAGE_LIMIT_MB` per account), `offers` (30 at most), `link_pages` (one per persona), `offer_earnings` (one row per offer, month and currency; deleted with the offer), and `character_media` / `style_presets` (hand-made lists capped on write by `CHARACTER_LIMITS`: 24 media, 30 presets).
- **Single-query joins & explicit columns:** prefer `JOIN` + explicit column lists over `SELECT *` or N+1 queries.
