# Security

How the app protects accounts and data, and what to keep in mind when changing it. Keys, personas and isolation are in
[ARCHITECTURE.md](ARCHITECTURE.md).

## Login

- **Wrong passwords** (`ThrottleService`, `THROTTLE_POLICIES`): counted in the database, so all copies of the app count together. Each attempt is counted _before_ it is checked, in one SQL statement: many guesses at once get no extra tries.

  | Counted per                         | Attempts | Then locked for                                 |
  | ----------------------------------- | -------- | ----------------------------------------------- |
  | Account (also unknown emails)       | 5        | 1 min, doubling with each further try up to 1 h |
  | Two-factor codes of an account      | 5        | the same                                        |
  | Current password, asked in Settings | 5        | the same                                        |
  | Network, wrong logins               | 50       | 1 min up to 15 min                              |
  | Network, sign-ups and reset emails  | 10 each  | 10 min up to 1 h                                |

- **Known browsers** (`DeviceTokens`, cookie `aip_device`): a browser that logged in before has its own count, so an attacker cannot lock the owner out. It is not a login.
- **Two-factor login** (`TwoFactorService`): TOTP (RFC 6238). The secret is encrypted with a key from `APP_SECRET`, recovery codes are stored as HMACs, and every code works once. Turning it on, off, or renewing codes asks for the password again.
- **Lost phone and codes:** `npm run account` turns two-factor login off for the owner account. For another user the operator deletes the user's rows in `user_two_factor` and `user_recovery_codes`, after checking who is asking.
- **Passwords:** 8 characters or more, not one of the most used ones, not the email. Changes to password or two-factor login are emailed to the user.
- **Logins from a new device:** a login from a browser without a valid `aip_device` cookie for that account emails the user the time, browser and IP address (at most 10 emails an hour). The browser name comes from a fixed list, so an attacker cannot put text into the email.
- **Deleting an account** (`accounts/account-deletion-routes.ts`): asks for the password, and a login code when two-factor login is on. It deletes the user's rows (`USER_TABLES`) and erases every persona like deleting one persona does, repeated hourly for a day. It waits while a post is going out. The owner account cannot be deleted here, because it runs the server. Access given at a social network is not revoked there: the dialog and the email tell the user to do it.

## Requests and pages

- **CSRF** (`app/csrf-protection.ts`): every `/api` change must come from the app's own page (`Sec-Fetch-Site`, or `Origin` in older browsers), whatever its content type. Cookies are `HttpOnly`, `SameSite=Lax` (the OAuth return needs Lax) and `Secure` on https. Exempt are webhooks (no cookie, a signature) and `/api/browser/worker/*` (no cookie, the key of the user's extension). Never change data in a `GET` route.
- **The browser extension** (`modules/browser/worker-routes.ts`): sends a random 256-bit key with every request, never a cookie. The key opens only the job queue of one persona, not its data, and stops working when a new code is made or on **Disconnect**. Only its SHA-256 is stored. Wrong keys count per network (`browser-key`, 50), and a right key is never locked out by them.
- **CSP and other headers** (`app/security-headers.ts`): own scripts and styles only, no framing. No inline `<script>` or `<style>`, and no script, font or API of another site in the client. Cloudflare serves the static files without the Worker, so `client/public/_headers` repeats the page headers; a test keeps the two equal.

- **Public link pages** (`/p/<handle>`, `modules/offers`): the only pages without a login. They set no cookie, load only the app's own style and script, and all text is escaped. Links must be `https` and point straight at the saved offer, so there is no open redirect. Counting (`POST /api/links/<handle>/count`) is the only write a visitor causes: a network counts at most 600 times in 10 minutes (`link-count`), after that the page still works but does not count. The network address is stored only as a keyed hash in `auth_throttles`. The page says that the persona is AI-made.

## Files

- **Storage limit:** `STORAGE_LIMIT_MB` (250) per account, over all its personas. `MeteredMediaStore` wraps the media store, so nothing is stored without being counted; room is reserved in the same SQL statement that checks it, so uploads at the same time cannot pass the limit together. Users delete files in Settings → Storage. The Watermark tab keeps its files on the operator's own machine and is not counted.
- **Watermark media is uploaded only.** The server never downloads an address that a user typed.

## Floods (DoS and DDoS)

- **Limit per network** (`app/request-limit.ts`): 600 requests a minute, then `429` until the minute is over. It runs before login, body and database work. IPv6 counts per /64; webhooks have their own count. The counts are never in the database, so a flood causes no writes: Node counts in memory, the Worker uses Cloudflare's rate limiting binding (`ratelimits` in `server/wrangler.jsonc`, the same numbers). Static files on Cloudflare do not reach the Worker and are not counted.
- **Limit per login** (`refuseBusyUser`, same file): 50 API requests a minute for each logged-in device, or for the network when nobody is logged in. Pictures and videos (`/media/*`, `/pub/*`, watermark previews) and webhooks count only for the network limit. When a screen needs to ask the server again and again, keep it well below this limit (3 s or slower).
- **What it cannot stop:** an attack from thousands of networks, each under the limit. That has to be stopped before the app:
  - **Cloudflare:** network-level attacks are absorbed by Cloudflare itself. But each request that reaches the Worker, also one answered with `429`, uses the plan's daily requests (100,000 on the free plan). Rules that block before the Worker need your own domain on Cloudflare instead of `*.workers.dev`: add the domain to the Worker, set `workers_dev` to `false` so the old address is no way around, and create a rate limiting rule for `/api/` (the free plan has one, over 10 seconds). During an attack, turn on "Under Attack" mode, but let `/api/webhooks/*` and `/pub/*` through: providers cannot solve a challenge.
  - **Node host:** keep it behind Cloudflare or another proxy, let the firewall accept only that proxy, and set `CLIENT_IP_HEADER`.

## Deploying

- The Solare workflow deploys only `main`, and sends the SFTP password only to the server whose SSH key is in the secret `SOLARE_SFTP_HOST_KEY`.

## Settings for the operator

- `APP_SECRET`: long and random (`openssl rand -base64 32`), and never changed: passwords, API keys and two-factor secrets depend on it.
- `CLIENT_IP_HEADER` (Node only): behind a proxy, the header in which _your_ proxy writes the client's address (`cf-connecting-ip`, `x-forwarded-for`). Without it all visitors count as one network, or are not limited at all when the proxy runs on the same machine. Leave it empty without a proxy, because then anybody can send that header. Cloudflare Workers needs no setting.
- `ALLOW_SIGNUP=false` when only existing accounts should use the server.
- `RESEND_API_KEY` and `MAIL_FROM`: without them, security emails only go to the server log. Reset links are never written to the log of a public server, because whoever reads it could take over an account: the login page then says that this server cannot send emails. On `localhost` the link is logged.

## Known limits

- On Cloudflare's free plan (10 ms CPU per request) passwords use 20,000 PBKDF2 rounds, below today's advice of 600,000. The pepper in `APP_SECRET` covers a stolen database; raise `PASSWORD_ROUNDS.cloudflare` (at most 100,000 there) on a paid plan.
- Sign-up says when an email already has an account. Hiding that needs email confirmation at sign-up.
- A session ended on another device can work for up to 30 s more on another copy of the app (session cache).
