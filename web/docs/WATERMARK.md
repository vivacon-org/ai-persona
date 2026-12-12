# Local watermark tools

The main app's local **Watermark** tab uses Antigravity CLI (`agy`), FFmpeg/FFprobe, Python 3.12 or newer, and the packages in `web/requirements-watermark.txt`.

From `web/`, use `npm run watermark:setup` or run `.\scripts\setup-watermark.ps1` on Windows. Check readiness with `npm run watermark:check`, then start the app with `npm start`.

Sign in through the Watermark tab with Google OAuth, or use the API key mode with `ANTIGRAVITY_API_KEY` in the project environment.

Each repair attempt starts a fresh Antigravity conversation. The agent can revise and rerun its script in that conversation. The app clears the saved OAuth conversation or removes the isolated API-key profile only after validating and saving the output. Failed, timed-out, and stopped attempts retain their saved context.

The [independent Cloudflare image repair service](CLOUDFLARE.md#independent-watermark-worker) is available for small visible image overlays. Video still uses the local runner.
