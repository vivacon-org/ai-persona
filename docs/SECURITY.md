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

## Requests and pages

- **CSRF** (`app/csrf-protection.ts`): every `/api` change must come from the app's own page (`Sec-Fetch-Site`, or `Origin` in older browsers), whatever its content type. Cookies are `HttpOnly`, `SameSite=Lax` (the OAuth return needs Lax) and `Secure` on https. Webhooks are exempt: they use no cookie and carry a signature. Never change data in a `GET` route.
- **CSP and other headers** (`app/security-headers.ts`): own scripts and styles only, no framing. No inline `<script>` or `<style>`, and no script, font or API of another site in the client. Cloudflare serves the static files without the Worker, so `client/public/_headers` repeats the page headers; a test keeps the two equal.

## Settings for the operator

- `APP_SECRET`: long and random (`openssl rand -base64 32`), and never changed: passwords, API keys and two-factor secrets depend on it.
- `CLIENT_IP_HEADER` (Node only): behind a proxy, the header in which _your_ proxy writes the client's address (`cf-connecting-ip`, `x-forwarded-for`). Without it all visitors count as one network. Leave it empty without a proxy, because then anybody can send that header. Cloudflare Workers needs no setting.
- `ALLOW_SIGNUP=false` when only existing accounts should use the server.
- `RESEND_API_KEY` and `MAIL_FROM`: without them, security emails and reset links only go to the server log.

## Known limits

- On Cloudflare's free plan (10 ms CPU per request) passwords use 20,000 PBKDF2 rounds, below today's advice of 600,000. The pepper in `APP_SECRET` covers a stolen database; raise `PASSWORD_ROUNDS.cloudflare` (at most 100,000 there) on a paid plan.
- Sign-up says when an email already has an account. Hiding that needs email confirmation at sign-up.
- A session ended on another device can work for up to 30 s more on another copy of the app (session cache).
