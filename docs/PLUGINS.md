# Integration plugins

Every third-party service in AI Persona is a **plugin**: one folder under `server/src/plugins/<id>/` and one line in
`server/src/plugins/registry.ts`. The cards in Settings → Connections, the list of keys a customer may store, the Test
button and the on/off switch all come from the plugins, so adding a service needs no change to the core, the client or
the database.

| Plugin       | Connects with                         | Parts of the app it can do                  |
| ------------ | ------------------------------------- | ------------------------------------------- |
| `meta`       | OAuth (Facebook Login) or token + IDs | publish, analytics, trends, inbox (webhook) |
| `youtube`    | OAuth (Google) or own keys            | publish (Shorts), analytics, inbox          |
| `tiktok`     | OAuth (Login Kit) or access token     | analytics                                   |
| `gemini`     | API key                               | text-ai, image-ai, video-ai (paid tier)     |
| `cloudflare` | account ID + API token                | image-ai                                    |
| `flow`       | the user's own browser (extension)    | image-ai, video-ai (the user's Flow tab)    |

## Parts of the app and who does the work

The core never asks for Meta or Gemini. It asks for a **part** (`app/feature-catalog.ts`), and `app/feature-providers.ts` finds
the persona's provider for it:

| Part        | Providers used | Port a plugin implements                                                         |
| ----------- | -------------- | -------------------------------------------------------------------------------- |
| `text-ai`   | one            | `TextAi` (prompts, captions, reply drafts)                                       |
| `image-ai`  | one            | `ImageGenerator` (pictures of the persona)                                       |
| `video-ai`  | one            | `VideoGenerator` (a clip that starts with a given picture)                       |
| `trends`    | one            | `TrendFeed`                                                                      |
| `publish`   | many           | `Publisher`, one per network (posting and that network's rules)                  |
| `analytics` | many           | `AnalyticsSource` per network; `InsightsFeed` for single posts made with the app |
| `inbox`     | many           | `InboxChannel`, one per network                                                  |

- **A provider is connected** when its plugin is on and has keys or a linked account.
- **One:** the customer picks a provider in Settings → Connections (Providers), or leaves it on Automatic (the first connected one, in
  `registry.ts` order). **Many:** every connected provider takes part unless the customer unticks it.
- **None connected:** the part answers "Connect a provider in Settings → Connections to use this: …" (HTTP 503) and the
  screen says so with a link to Settings.
- **The chosen provider is not connected:** the part stops and says which one to connect. The app never switches to another
  provider on its own, because that would spend another account's quota.
- Choices are rows in `persona_feature_providers`. `GET /api/features` lists the parts, their state, providers and networks;
  `PUT /api/features/:id` saves `{providers: [ids]}`, or `{providers: null}` for Automatic.

Networks (Instagram, YouTube, …) are plain strings that come with their names from the plugins. No list of them exists in
the core or in the client.

## How it fits together

```mermaid
flowchart LR
  subgraph plugins["server/src/plugins"]
    R[registry.ts] --> M[meta] & Y[youtube] & T[tiktok] & G[gemini] & C[cloudflare]
  end
  subgraph app["server/src/app"]
    P[platform.ts] -->|keys, switches| B[build.ts]
    B --> I[integrations.ts]
    IR[integration-routes.ts]
    FR
    F
  end
  I -->|create per persona| R
  I --> F[feature-providers.ts]
  F -->|ports| Core[core modules]
  P -->|key names| A[accounts: persona_keys]
  FR[feature-routes.ts] -->|GET/PUT /api/features| Choice[Settings → Connections: Providers]
  IR -->|GET/PUT /api/integrations| Client[Settings → Connections: Integrations]
```

- **platform.ts** reads the persona's decrypted keys (`persona_keys`), switches (`persona_integrations`) and provider choices; the key names a
  persona may store are every plugin's credential fields (`pluginKeyDefs()`). Fields of an `ai` plugin are shared by all
  personas of the account; those of a `social` plugin belong to one persona.
- **integrations.ts** calls every plugin's `create()` for the persona. A plugin that is **on** gets its own credential
  fields only and, if it has OAuth, the persona's linked account. A plugin that is **off** gets neither, so it is "not
  connected" and nothing uses it.
- **feature-providers.ts** picks the provider(s) for each part from the connected plugins and the persona's choices.
- The **core modules never import a plugin**; plugins import the core's public pieces. `architecture.test.ts` enforces
  both directions, that plugins never import `app/` or each other, and that the core names no provider or network.

## The contract

```ts
export interface Plugin {
  readonly manifest: PluginManifest; // id, name, category, description, docsUrl, credentials, oauth, browser, capabilities
  readonly webhook?: PluginWebhook; // the provider pushes events to POST /api/webhooks/<id>
  oauth?(config: PluginConfig): OAuthProvider; // how an account is linked with "Connect"
  create(context: PluginContext): PluginInstance; // no I/O: called on every container build
}

export type PluginInstance = {
  connected(): Promise<boolean>; // keys saved or an account linked; no call to the service
  test(): Promise<string>; // the Test button: a free call; throw with a readable message when it fails
  adapters: PluginAdapters; // textAi, imageAi, videoAi, trends, videoDownloader, publishers, analytics, insights, inbox
  usage?(): Promise<ServiceUsage>; // how much of the service's limits is used
  sync?(force: boolean): Promise<void>; // picks up what another copy of the app learned
};
```

`PluginContext` gives a plugin only what it needs: `personaId`, `config` (the few operator settings plugins use: the Meta API
version and the Gemini gateway and models; never `APP_SECRET` or another plugin's keys), its own decrypted `credentials`, its
`linkedAccount` (OAuth, or null), `state` (its own small values, e.g. Meta's usage reading), the persona's `quotaLimiter` and
`hashtagCache`, `aiBinding` (the server's Workers AI, operator only) and `clock`.

- **Credentials** are fields the customer pastes. Each `name` is unique across all plugins (upper snake case, e.g.
  `OPENAI_API_KEY`); it is the `persona_keys` row name. Values are encrypted per persona (AES-256-GCM bound to persona and
  name) and the browser only ever sees a hint. Mark ids `secret: false` so they are shown in full.
- **OAuth**: `oauth()` returns an `OAuthProvider` with the same id as the plugin: authorize URL, code exchange, renewal and
  revoking. The engine (`modules/settings/infra/client/social-oauth.ts`) knows no provider: it keeps state cookies, PKCE,
  encrypted grants and the hourly renewal. The operator's app comes from env by convention: `OAUTH_<ID>_CLIENT_ID`,
  `OAUTH_<ID>_CLIENT_SECRET`, optional `OAUTH_<ID>_REDIRECT_URI` and `OAUTH_<ID>_LOGIN_CONFIG_ID`. The older names
  (`TIKTOK_CLIENT_KEY`, `YOUTUBE_OAUTH_CLIENT_ID`, `META_APP_ID`, …) still work. The consent page opens in a window of its
  own, which reports back and closes (`client/src/shared/utils/connection-window.ts`); with popups blocked it uses the tab.
- **Adapters** implement the core's ports, never expose a provider's client. Fill in one per capability in the manifest.
- **Lost answers:** `publish()` of a `Publisher` throws only when nothing was posted. Wrap every call before the post is public in
  `hiddenStep()`. When the answer to the call that makes it public is lost (timeout, server error, unreadable), ask the network what
  happened, and throw `UnansweredError` when it cannot tell: the user is asked before it can be sent again. Clients throw
  `UnansweredError` for changes only, never for reads.
- **`formats`** of a `Publisher` (optional) lists the formats a network takes, when it does not take all. A post for it in another
  format is refused before posting, and Autopilot leaves the network out. When none of the networks the user chose takes a post, it
  waits for them with the reason. YouTube takes `reel` only. **`carouselVideos: false`**
  says that a carousel may hold pictures only, like on a Facebook Page.
- **Order in `registry.ts` matters** for "one" parts: Cloudflare stands before Gemini, so a Gemini key saved for texts never
  starts paid pictures by itself. The customer chooses Gemini for pictures in Settings → Connections → Providers.
- **`videoDownloader`** (optional, no capability) gets the video behind a public post link of the plugin's own network:
  `handles(link)`, `locate(link)` for the player and `download(link, maxBytes)` for the text AI. Studio and the post popup ask
  whichever plugin that is on handles the link. Only `meta` has one, for Instagram Reels.

## Google Flow

Google Flow has no API. The `flow` plugin has `browser: true` in its manifest, so it gets `context.browserJobs` (`modules/browser`), and the
Chrome extension in [`flow-bridge/`](../flow-bridge/README.md) makes the picture or video in the user's own signed-in Flow tab.

- The extension calls the app, never the other way round, so this works for the online copy without a tunnel. Its key opens only
  `/api/browser/worker/*`, for one persona.
- With no tab at work, an order fails as "unavailable": Autopilot waits and does not count it as a failure.
- The user records the steps in Flow once per kind: post pictures, tall 9:16 pictures and videos. Format, length and model are the
  ones chosen in that recording; the app's quality setting does not reach it. Pictures come back as JPEG.
- It never gets past a check for humans, a limit or a refusal of Flow. When Flow asks for a person, all jobs stop until the
  user presses Resume. Keep it that way: no stealth browser, no captcha tokens, no pool of accounts.

## Webhooks

`Plugin.webhook` serves the whole server, before any persona is known: `handshake()` answers the provider's GET, `verify()`
checks the signature on the raw body, `parse()` turns the payload into inbox events per provider account.
`app/webhook-routes.ts` does the rest:

1. It is 404 until the operator's secrets are set (`WEBHOOK_<ID>_VERIFY_TOKEN` and the OAuth app's secret), 403 for a bad signature, and limited to 1 MB.
2. `webhook_accounts` says which personas linked the account. **Rows come only from OAuth**, never from an id a customer
   typed: otherwise anybody could type somebody else's account id and receive its comments.
3. Each persona's inbox checks that the plugin is on and that the account is still the connected one.
4. If saving fails it answers 500, so the provider sends the events again; saving twice makes one row.

The same comments are also fetched hourly, so a lost event, or a provider without webhooks (YouTube), only means a delay.

## Writing a new plugin

1. `cd server && npm run plugin:new -- <id>` copies `plugins/template/` to `plugins/<id>/<id>-plugin.ts` and adds it to
   `PLUGINS`.
2. Fill in the manifest: name, description, docs link, credential fields, capabilities.
3. Keep the HTTP client in the plugin's own folder (wrap `fetch` in a function, never pass the global as a value). In
   `create()` build it from `context.credentials` and return the ports from the table above. A social network that only
   posts returns `publishers`; the core, the client and the database need no change.
4. Make `test()` a free, read-only call ("who am I", "list models") and return what it found.
5. Add the name, description and field labels to `client/src/shared/i18n/en-us.json` and `vi.json`, then
   `npm run i18n:keys` in `client/` (the page translates them through `translateExternalText`).
6. Test with a fake `fetch` (tests never use the network) and run `npm run lint`, `npm test`: every registered plugin
   must pass `expectPluginContract` (`test/support/plugin-contract.ts`).

## Review checklist

- No secret in a log line, an error message or a response; errors from the provider are summarised, not echoed.
- `create()` does no I/O; `test()` costs nothing and changes nothing on the customer's account.
- Works on both runtimes (Node and Workers): web APIs only, no `node:*` imports.
- A provider's "token rejected" answer tells the customer to reconnect or replace the key; rate limits are not errors.
- New strings are in both language files.

`test/integration/providers.test.ts` adds an invented network and two text AIs as plugins only, and drives them through the
real app. Use it as a worked example.

## Not done yet

- One account per provider in a persona: keys (`META_PAGE_ID`, …) and `connection.<provider>` are single values. A user
  with several accounts makes a persona for each ([ARCHITECTURE.md](ARCHITECTURE.md#accounts-and-personas)).
- The model and rate settings in Settings → App settings are Gemini's. A second text AI brings its own models, but has no
  settings screen for them yet.
- The weekly budget of 30 hashtags is Instagram's rule, kept in the Trends module. A second trends plugin must also prefix
  its post ids and page cursors, because sources are not tied to a provider.
- Scheduled posts to a network that was disconnected or turned off fail when due with a message that says so. They can be
  retried.
- The operator's Meta API version and Gemini gateway are still named fields of the server config.
- The local watermark tool uses Gemini directly. It is not part of the deployed app.
- Customer-hosted plugins are out of scope: customer code never runs on our servers.
