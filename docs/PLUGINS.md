# Integration plugins

Every third-party service in AI Persona is a **plugin**: one folder under `server/src/plugins/<id>/` and one line in
`server/src/plugins/registry.ts`. The Integrations page in Settings, the list of keys a customer may store, the Test
button and the on/off switch all come from the plugins, so adding a service needs no change to the core, the client or
the database.

| Plugin       | Connects with                         | Capabilities                                | Adapter it provides    |
| ------------ | ------------------------------------- | ------------------------------------------- | ---------------------- |
| `meta`       | OAuth (Facebook Login) or token + IDs | publish, analytics, trends, inbox (webhook) | `metaGraph`, `inbox`   |
| `youtube`    | OAuth (Google, read-only) or own keys | analytics, publish (uploads), inbox         | `youtubeData`, `inbox` |
| `tiktok`     | OAuth (Login Kit) or access token     | analytics                                   | `tiktokVideos`         |
| `gemini`     | API key                               | text-ai                                     | `textAi`               |
| `cloudflare` | account ID + API token                | image-ai                                    | `imageAi`              |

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
  end
  I -->|create per tenant| R
  I -->|clients| Core[core modules]
  P -->|key names| A[accounts: tenant_keys]
  IR -->|GET/PUT /api/integrations| Client[Settings → Integrations]
```

- **platform.ts** reads the tenant's decrypted keys (`tenant_keys`) and switches (`tenant_integrations`); the key names a
  tenant may store are every plugin's credential fields (`pluginKeyDefs()`).
- **integrations.ts** calls every plugin's `create()` for the tenant. A plugin that is **on** gets its own credential
  fields only and, if it has OAuth, the tenant's linked accounts. A plugin that is **off** gets neither, so its clients are
  "not configured" and nothing uses it. For each adapter the core gets the first enabled plugin that provides it;
  `inbox` is the exception: the channels of **every** enabled plugin are used together.
- The **core modules never import a plugin**; plugins import the core's public pieces. `architecture.test.ts` enforces
  both directions, and that plugins never import `app/` or each other.

## The contract

```ts
export interface Plugin {
  readonly manifest: PluginManifest; // id, name, category, description, docsUrl, credentials, oauth, capabilities
  readonly webhook?: PluginWebhook; // the provider pushes events to POST /api/webhooks/<id>
  create(context: PluginContext): PluginInstance; // no I/O: called on every container build
}

export type PluginInstance = {
  test(): Promise<string>; // the Test button: a free call; throw with a readable message when it fails
  adapters: PluginAdapters; // textAi, imageAi, metaGraph, youtubeData, tiktokVideos, inbox
};
```

`PluginContext` gives a plugin only what it needs: `tenantId`, `config` (the few operator settings plugins use: the Meta API
version and the Gemini gateway; never `APP_SECRET` or another plugin's keys), its own decrypted `credentials`,
`linkedAccounts` (OAuth, or null), `state` (its own small values, e.g. Meta's usage reading; it cannot read other
settings), the tenant's `quotaLimiter`, `serverImageGenerator` (operator only) and `clock`.

- **Credentials** are fields the customer pastes. Each `name` is unique across all plugins (upper snake case, e.g.
  `OPENAI_API_KEY`); it is the `tenant_keys` row name. Values are encrypted per tenant (AES-256-GCM bound to tenant and
  name) and the browser only ever sees a hint. Mark ids `secret: false` so they are shown in full.
- **OAuth** (`manifest.oauth.provider`) points at the OAuth engine (`modules/settings/infra/client/social-oauth.ts`),
  which holds each provider's authorize and token URLs, scopes and renewal rules, and keeps linked accounts alive hourly.
  The operator's app credentials stay in env (`TIKTOK_CLIENT_KEY`, `YOUTUBE_OAUTH_CLIENT_ID`, `META_APP_ID`, …).
- **Adapters**: `textAi` (the `GeminiClient` contract) and `imageAi` (the persona `ImageGenerator` port) are generic:
  any plugin may provide them. The social adapters are the clients the core's platform features use today.

## Webhooks

`Plugin.webhook` serves the whole server, before any tenant is known: `handshake()` answers the provider's GET, `verify()`
checks the signature on the raw body, `parse()` turns the payload into inbox events per provider account.
`app/webhook-routes.ts` does the rest:

1. It is 404 until the operator's secrets are set, 403 for a bad signature, and limited to 1 MB.
2. `webhook_accounts` says which tenants linked the account. **Rows come only from OAuth**, never from an id a customer
   typed: otherwise anybody could type somebody else's account id and receive its comments.
3. Each tenant's inbox checks that the plugin is on and that the account is still the connected one.
4. If saving fails it answers 500, so the provider sends the events again; saving twice makes one row.

The same comments are also fetched hourly, so a lost event, or a provider without webhooks (YouTube), only means a delay.

## Writing a new plugin

1. `cd server && npm run plugin:new -- <id>` copies `plugins/template/` to `plugins/<id>/<id>-plugin.ts` and adds it to
   `PLUGINS`.
2. Fill in the manifest: name, description, docs link, credential fields, capabilities.
3. Build the client in `create()` from `context.credentials` (wrap `fetch` in a function, never pass the global as a
   value) and return it as the adapter for its capability. Put an HTTP client the core does not know yet in the plugin's
   own folder.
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

## Not done yet

- The OAuth engine still lists its three providers itself; moving each provider's OAuth spec into its manifest is next.
- Platform features (Instagram publishing rules, YouTube uploads, analytics per platform) still use the platform
  clients; a generic `publish` / `analytics` port for new social networks comes with the first such plugin.
- One account per provider per tenant: keys (`META_PAGE_ID`, …) and `connection.<provider>` are single values. Several
  Pages or channels at once needs an account id on both, and on every place that uses a client.
- For `textAi` and `imageAi` the first enabled plugin wins; there is no choice between two providers yet.
- Turning a plugin off does not pause its scheduled posts: they fail when due and can be retried.
- Customer-hosted plugins are out of scope: customer code never runs on our servers.
