# Flow bridge

Makes pictures and videos in **your own Google Flow tab** and gives them to your apps through a small local API. Google Flow has
no API of its own.

```mermaid
flowchart LR
  A[AI Persona] & B[Your other apps] -->|key per app| API[Bridge on 127.0.0.1:8790]
  X[Chrome extension] -->|asks for jobs, hands in files| API
  X -->|repeats your recorded steps| F[Your Flow tab]
```

## Read this first

- **Your Google Account is at risk.** Google's terms forbid getting around its systems, and it can limit or close an account that
  looks automated. Use a separate Google Account for Flow, never the one that owns your YouTube channel or your mail.
- **It does not get around anything.** When Flow shows a check for humans, an "unusual activity" notice or a sign-in, all jobs stop
  until you look at it and press Resume. A prompt that Flow refuses fails with Flow's reason.
- **For your own apps.** Do not sell or share access to your Flow account through it.
- Every job uses your Flow credits. The limit is 30 jobs a day unless you change it.

## Set up

1. In the main folder of the project: `npm run flow`. It builds the extension, prints two keys the first time (save them), and starts
   the bridge and AI Persona on `http://localhost:8787`. Next time the same command is all you need.
2. Chrome → `chrome://extensions` → Developer mode → **Load unpacked** → choose `flow-bridge/dist/extension`. After an update of this
   project, press the reload arrow there and reload the Flow tab.
3. Open a project in [Google Flow](https://flow.google.com/), click the extension, paste the **extension's key**, **Save**.
4. Under **Teach the steps**, record each kind you need by hand (see below).
5. Click **Use this Flow tab for jobs**. Keep the tab in a window of its own that stays visible: Chrome slows hidden tabs down.
6. In AI Persona: Settings → Connections → Google Flow, paste the **other key**, press Test, and choose Google Flow for pictures and
   videos under Providers.

The app must run on the same computer. The copy on Cloudflare cannot reach the bridge. Lost a key? Run
`npm --prefix flow-bridge run key -- extension` or `npm --prefix flow-bridge run key -- add ai-persona` for a new one.

### Teach the steps

Click a kind in the extension, make one in Flow, and press **Save** in the bar at the bottom left right after the click that starts it.
The bar then waits for the result and says whether it could be read. This uses credits once per kind.

| Kind                                         | AI Persona uses it for                                                     | Format in Flow               |
| -------------------------------------------- | -------------------------------------------------------------------------- | ---------------------------- |
| Picture from a text and pictures             | Posts                                                                      | 4:5, or 1:1 if there is none |
| Tall picture (9:16) from a text and pictures | Stories, and the first picture of a Reel                                   | 9:16                         |
| Video from a text and a picture              | Reels                                                                      | 9:16                         |
| The three kinds without pictures             | Only while no picture is pinned in the Persona tab, or for your other apps | the same                     |

While you record:

- Start with an empty prompt box, and leave out nothing: picture or video, model, format, **one result**, prompt, picture, start.
- Choose the format even when it is already right. The job before may have used another one, and only what you click is repeated.
- Any prompt will do. It is not saved, and neither is the picture.

"Could not be read" with an address: press **Allow downloads from Google** in the extension, and record again.
When Flow changes its page, a job fails with the name of the control that is gone. Record that kind again.

## API

Every request needs `Authorization: Bearer <key>`. Make one key per app with `npm run key -- add <name>`; `npm run key -- remove <name>`
takes it away at once. An app sees only its own jobs.

| Request                   | What it does                                                                                                                                                                    |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /v1/jobs`           | Orders one: `{"kind": "image" or "video", "prompt": "…", "files": [{"name", "mimeType", "data": base64}], "tall": true for 9:16}`, at most 4 pictures. Answers 202 with the job |
| `GET /v1/jobs/:id`        | `status`: `queued`, `running`, `done`, `failed` or `cancelled`, with `error` or `output`                                                                                        |
| `GET /v1/jobs/:id/output` | The file; pictures are JPEG                                                                                                                                                     |
| `DELETE /v1/jobs/:id`     | Takes back a job that has not started                                                                                                                                           |
| `GET /v1/status`          | Whether a Flow tab is connected, why it is paused, and how many jobs are used today                                                                                             |

```sh
curl -s http://127.0.0.1:8790/v1/jobs -H "Authorization: Bearer $FLOW_KEY" -H "Content-Type: application/json" \
  -d '{"kind":"image","prompt":"a cafe in the rain"}'
```

- Jobs run one after another. The same order sent again before its file was fetched answers with the same job, so a timeout does not
  pay twice. A job that started is never started again by itself.
- 503 means no Flow tab or paused, 429 the daily limit or a full queue. `error` says which.
- Jobs live in memory and files for a day: after a restart of the bridge, order again.

| Setting (environment)     | Default                                                                       |
| ------------------------- | ----------------------------------------------------------------------------- |
| `FLOW_BRIDGE_PORT`        | 8790                                                                          |
| `FLOW_BRIDGE_DAILY_LIMIT` | 30                                                                            |
| `FLOW_BRIDGE_HOST`        | 127.0.0.1. Any other value opens the bridge, and your credits, to the network |

`npm start` in this folder runs the bridge alone. `npm run check` runs format, types, tests and the build. The tests use an invented page, never Google Flow.
