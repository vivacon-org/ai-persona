# Flow bridge

Makes pictures and videos in **your own Google Flow tab**, for AI Persona and for your other apps. Google Flow has no API of its own.
A Chrome extension repeats steps that you showed it once. It gets its jobs from one of two places:

```mermaid
flowchart LR
  A[AI Persona, online or on this computer] --- X[Chrome extension]
  X -->|repeats your recorded steps| F[Your Flow tab]
  B[Your other apps] -->|key per app| API[Local bridge on 127.0.0.1:8790]
  API -.->|instead of AI Persona| X
```

## Read this first

- **Your Google Account is at risk.** Google's terms forbid getting around its systems, and it can limit or close an account that
  looks automated. Use a separate Google Account for Flow, never the one that owns your YouTube channel or your mail.
- **It does not get around anything.** When Flow shows a check for humans, an "unusual activity" notice or a sign-in, all jobs stop
  until you look at it and press Resume. A prompt that Flow refuses fails with Flow's reason.
- **For yourself.** Do not sell or share access to your Flow account through it.
- Every job uses your Flow credits. The limit is 30 jobs in 24 hours.
- It works only while Chrome is open with the Flow tab. Without it, a job is refused or taken back, and Autopilot waits.

## Set up with AI Persona

1. In AI Persona: Settings → Connections → **Google Flow (your Chrome)** → Set up → **Download the extension**. Unzip it.
2. Chrome → `chrome://extensions` → Developer mode → **Load unpacked** → choose the folder. For a new version, replace the files in the
   folder, press the reload arrow there and reload the Flow tab.
3. In AI Persona press **Connect your browser** and copy the code. Click the extension, paste the code, press **Connect**, and allow the
   address of the app when Chrome asks. A code is for one persona; the extension works for the persona whose code it got last.
4. Open a project in [Google Flow](https://flow.google.com/). Under **Teach the steps**, record each kind you need by hand (see below).
5. Click **Use this Flow tab for jobs**. Keep the tab in a window of its own that stays visible: Chrome slows hidden tabs down.
6. In AI Persona press **Test**, then choose Google Flow for pictures and videos under Providers.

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

## Your other apps: the local bridge

The bridge gives apps on your computer an API. It needs Node.js 24.

1. In this folder: `npm install`, then `npm run key -- extension`. Paste the code it prints into the extension. The extension now works for
   the bridge instead of AI Persona, until you paste another code.
2. `npm run key -- add <name>` prints a key for an app.
3. `npm start`

Every request needs `Authorization: Bearer <key>`. `npm run key -- remove <name>` takes a key away at once. An app sees only its own jobs.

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

## Develop

`npm run build` puts the extension into `dist/extension`. `npm run check` runs format, types, tests and the build. The tests use an
invented page, never Google Flow. AI Persona serves the same endpoints for the extension as the bridge does under `/v1/worker/`
(`server/src/modules/browser/worker-routes.ts`): change both. Raise `version` in the manifest with every change of the extension.
