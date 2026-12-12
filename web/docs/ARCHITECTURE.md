# AI Persona architecture

The browser uses the same React client and Hono API locally and on Cloudflare. Google Flow stays a manual step between prompt generation and media upload.

## Cloudflare deployment

```mermaid
flowchart LR
  Browser["Browser"]
  Flow["Google Flow"]
  Gemini["Gemini API"]
  Meta["Meta Graph API"]

  subgraph Cloudflare
    Assets["Workers Static Assets"]
    Worker["AI Persona Worker and Hono API"]
    D1["D1 (app data, settings, logs)"]
    Media["KV by default, optional R2"]
    Gateway["Cloudflare AI Gateway"]
    Hourly["Hourly cron"]
    Minute["Every-minute cron"]
    Queue["ai-persona-fetch queue"]
    Consumer["Queue consumer (one job per invocation)"]
    RepairWorker["Separate watermark Worker"]
    RepairObject["Image repair Durable Object"]
  end

  Browser --> Assets
  Browser --> Worker
  Browser -. "Use prompt and upload result" .-> Flow
  Worker --> D1
  Worker --> Media
  Worker -->|"Generate prompt and draft"| Gateway
  Gateway --> Gemini
  Worker -->|"Publish now or collect insights manually"| Meta
  Meta -->|"Download media via /pub/results/"| Worker
  Worker -->|"Refresh trends"| Queue
  Hourly -->|"Enqueue due sources and insight jobs"| Queue
  Hourly -->|"Housekeeping"| Worker
  Minute -->|"Enqueue scheduled publications"| Queue
  Queue --> Consumer
  Consumer -->|"Fetch feed pages, publish, or read insights"| Meta
  Consumer -->|"Write posts, trimmed snapshots, and job results"| D1
  Browser -->|"Optional image repair site"| RepairWorker
  RepairWorker -->|"Authenticated pixel patch"| RepairObject
```

## Request flows

| Flow | Where work happens |
| --- | --- |
| Generate a prompt | `POST /api/candidates/:id/prompt` awaits Gemini and returns the prompt and draft in the same response. The Cloudflare deployment routes Gemini requests through AI Gateway. Network wait is wall time. Image loading, encoding and JSON handling use CPU. |
| Refresh trends | The API or hourly cron enqueues one message per source. A consumer fetches one Meta page, reads existing IDs in one query and writes posts and trimmed snapshots in one D1 batch. Existing workflow status and known media survive refreshes. |
| Publish | The API publishes a draft immediately. The every-minute cron queues due scheduled posts and the consumer publishes them. Both paths claim the post in D1 and save each platform result so retries can skip completed platforms. |
| Repair an image | The independent Worker authenticates a pixel patch and forwards it to its Durable Object. The object repairs a small selected rectangle in TypeScript. The browser keeps the full image and exports the result. |

The reported queue CPU baseline was **17.43 ms average and 23 ms maximum across seven invocations**. This change reduces D1 round trips and avoids decoding each existing post's media JSON during ingestion. It requires a production measurement to establish the new CPU distribution. [Cloudflare Queues limits](https://developers.cloudflare.com/queues/platform/limits/)

## Publishing formats

| Format | Instagram | Facebook Page |
| --- | --- | --- |
| Photo | One image | One image |
| Reel | One video | One hosted video uploaded through the Reel API |
| Story | One image or video for eligible accounts | One image or video for eligible Pages |
| Carousel | 2 to 10 images and videos | 2 to 10 photos attached to a feed post |

Old drafts infer the format from their media. Explicit Story selection is required. Meta applies account permissions and media specs. The current Flow upload limit is 25 MB per file. The feed-insights collector skips Stories. [Instagram content publishing](https://developers.facebook.com/documentation/instagram-platform/content-publishing), [Facebook Reels API](https://www.postman.com/meta/facebook/documentation/r56bjfd/facebook-api), [Facebook Page Photos](https://developers.facebook.com/docs/graph-api/reference/page/photos/)

## Code boundaries

- `src/client` renders the UI. `src/server/routes` handles HTTP, validation at the boundary, and responses.
- `src/domain/services` owns use cases and business rules. Services depend on ports. Repository dependencies use the `Repo` suffix and service instances use the `Service` suffix.
- `src/infra` implements persistence and API clients. The Instagram and Facebook publishers each own their platform's publishing flow.
- `src/server/build.ts` composes services. Local uses SQLite and the filesystem. Cloudflare uses D1 and KV or R2.
- `src/watermark-worker` is independently deployable. The local Antigravity/FFmpeg runner remains under `src/watermark`.

- [Cloudflare deployment](CLOUDFLARE.md)
- [Local watermark setup](WATERMARK.md)
