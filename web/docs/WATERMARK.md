# Local watermark tools

The local **Watermark** screen has two tabs. **General** uses Antigravity CLI, FFmpeg/FFprobe, Python 3.12 or newer, and the packages in `web/requirements-watermark.txt`. **Custom** offers a [Gemini script](GOOGLE-FLOW-WATERMARK-SCRIPT.md) for Google Flow videos and uses Node.js and FFmpeg/FFprobe.

Set `FEATURE_WATERMARK_GENERAL_TAB=false` in the project `.env` to hide General and disable its API routes. Custom remains available on the local server. The legacy `FEATURE_WATERMARK_REMOVAL` setting is used when the new flag is absent.

From `web/`, use `npm run watermark:setup` or run `.\scripts\setup-watermark.ps1` on Windows. Check readiness with `npm run watermark:check`, then run `yarn start` to rebuild the client and start the app.

Sign in through the Watermark tab with Google OAuth, or use the API key mode with `ANTIGRAVITY_API_KEY` in the project environment.

Each repair attempt starts a fresh Antigravity conversation. The agent can revise and rerun its script in that conversation. The app clears the saved OAuth conversation or removes the isolated API-key profile only after validating and saving the output. Failed, timed-out, and stopped attempts retain their saved context.

The [independent Cloudflare image repair service](CLOUDFLARE.md#independent-watermark-worker) is available for small visible image overlays. Video still uses the local runner.
