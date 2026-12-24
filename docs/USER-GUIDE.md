# Getting started with AI Persona

AI Persona helps you run an AI-generated Instagram and Facebook persona: it watches trends, writes ideas and captions,
makes images of your persona, and publishes or schedules the posts.

Your account is private: your persona, media, posts, analytics and keys are visible only to you. Third-party services
(Gemini, Cloudflare, Meta, YouTube, TikTok) run on **your own accounts**, so their usage and limits are yours.

## 1. What you need before you start

| You need                                                                                 | Why                                                                             | Where to get it                                                                               |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| An **Instagram professional account** (Business or Creator)                              | Publishing, trends and insights                                                 | Instagram → Settings → Account type and tools → Switch to professional account                |
| A **Facebook Page** linked to that Instagram account                                     | Meta only allows publishing through a Page (no API posts to a personal profile) | Facebook → Pages → Create; then Instagram → Settings → Accounts Center → link the Page        |
| A **Google Gemini API key**                                                              | Writes ideas, prompts and captions                                              | [Google AI Studio](https://aistudio.google.com/apikey) → Create API key (free tier available) |
| _Optional:_ a **Cloudflare account** (account ID + API token with Workers AI permission) | Generates images of your persona                                                | Cloudflare dashboard → Workers AI; My Profile → API Tokens                                    |
| _Optional:_ a **YouTube channel** or **TikTok account**                                  | Analytics for those platforms                                                   | —                                                                                             |

## 2. Create your account

1. Open the app and choose **Create account**. Enter your email and a password (at least 8 characters).
2. You are logged in. On shared computers, log out from **Settings → Personas & account → Log out**; a session lasts 30 days.
3. Forgot your password? Choose **Forgot password** on the login page and follow the emailed link (valid 30 minutes).
   Changing or resetting your password logs you out everywhere.
4. Recommended: turn on **two-factor login** in **Settings → Personas & account**. Scan the QR code with an authenticator
   app (Google Authenticator, 1Password, ...), enter the code it shows, and save the 10 recovery codes. Each one logs you
   in once if you lose your phone. A password reset does not turn two-factor login off, so keep the codes.
5. After 5 wrong passwords or codes you have to wait: 1 minute, then 2, 4, up to an hour. A browser you logged in with
   before is counted apart, so somebody else guessing your password does not lock you out there.
6. A login from a browser we do not know sends you an email with the time, browser and network address. Was it not you?
   Change your password: that logs out every device.

## 3. Connect your services (Settings → Connections)

| Service                                | How to connect                                                                                                                           | Check it |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| **Meta** (Instagram + Facebook Page)   | Click **Connect**, log in with Facebook and share your Page and Instagram account. Manage several Pages? Pick one in **Account to use**. | **Test** |
| **Google Gemini**                      | Paste your API key and click **Save**.                                                                                                   | **Test** |
| **Cloudflare Workers AI** _(optional)_ | Paste your account ID and API token.                                                                                                     | **Test** |
| **YouTube** _(optional)_               | Click **Connect** and choose your channel (read-only access).                                                                            | **Test** |
| **TikTok** _(optional)_                | Click **Connect** and approve access (read-only).                                                                                        | **Test** |

- Each service has an **On** switch. Turn off what you don't use: the app stops using it and keeps its keys, so turning it
  back on needs no new setup. **Disconnect and delete keys** removes its keys and linked account.
- Keys are stored encrypted; only their last 4 characters are ever shown. To replace one, paste a new value; to remove it,
  click **Remove**.
- If **Connect** is not offered for a service yet, you can paste your own keys instead (advanced users).
- Connections renew themselves. If a service ever shows **Reconnect …** (for example after you changed your Facebook
  password or removed the app), click **Connect** again.

**Choose who does what (Settings → Connections → Providers).** Each part of the app lists the services that can do it.

- For writing, pictures and trends one service does the work. Pick it, or leave **Automatic**: the first one you connected.
- For publishing, numbers and comments every connected service is used. Untick the ones you want to leave out.
- **Needs a connection** means that part cannot work yet; the line below says what to connect. If you picked a service that is
  no longer connected, the app waits for you and does not switch to another one by itself.

## 4. Define your persona (Persona tab)

1. Write the **profile** (who she is, tone, interests) and a short **look** (appearance in a few lines). Every caption and
   image uses them.
2. Upload photos to the **gallery** and **pin up to 4** as identity references: image generation keeps the persona's face
   consistent with them.
3. Pick or edit **style presets** (mood, setting, lighting). A few starter presets are included.
4. Try **Try a look** to generate a test picture; remove shots you don't like with ✕.

## 5. Follow trends (Trends tab)

- Choose the Instagram **accounts** and **hashtags** to watch in **Settings → Trends**. They are refreshed automatically
  every few hours, and their best posts appear in the Trends tab.
- Meta allows **30 different hashtags per 7 days** per Instagram account, so choose them carefully.

## 6. Create posts (Studio tab)

1. Pick a trending post as inspiration. Your text AI writes an idea, an image prompt and a caption draft (it never copies the
   face or identity of the person in the original post).
   - **Reels:** the AI watches the whole video with its sound and writes a shot list for your persona: for every shot the height
     and side of the camera, its distance in metres, what the picture cuts off, the background from left to right, the
     movements, timing and speech. Distances are estimates, and it can miss a cut: compare the list with the Reel before you
     use it.
   - **Longer than 10 seconds:** the script comes in numbered parts, because one Flow clip is 10 seconds at most (12 parts at
     most). Make each part in Flow, join them in Flow or a video editor, add the music once, then upload the joined video.
   - **Instagram often does not share the video of a Reel.** The app then reads it from the public post when you write the
     prompt; there is nothing to install. You can also paste the link of another public Instagram Reel. It uses no login,
     so private posts do not work. Downloading may be against Instagram's terms, so use it only for videos you want to follow.
   - **When a download fails, or for a video from another network:** add the file (MP4 or MOV, 25 MB at most), for example a
     screen recording with sound. Links of other networks are not supported. Without the video the script is only a guess from the cover; Settings → Logs
     says why the download failed.
   - **Text on the video:** like the trend, catchy (a hook written for you when the trend has none), or no text. Video AI
     sometimes misspells text: then make the clip with "No text" and add the text in Instagram.
2. Make the image: **generate** it with your image AI, or create it in Google Flow from the prompt and **upload** it.
3. Review the caption and hashtags.

## 7. Publish (Posts tab)

- **Post now** or **Schedule** a time. Photos, carousels, Reels and Stories are supported for Instagram and your
  Facebook Page; the app checks each format's rules before posting.
- If one platform fails, a retry only posts to the ones that did not succeed.

## 8. Answer comments (Inbox tab)

- Comments from Instagram, your Facebook Page and YouTube, and Instagram mentions, are in one list. They arrive within
  seconds when the server has Meta's instant comments turned on, otherwise every hour; **Refresh** checks now.
- Filter by **Lead** (asks to buy or work together), **Question**, **Spam** or network. This is a quick guess from the
  words, used only for sorting: nothing is hidden or answered by itself.
- Write a reply, or press **Draft with AI** for a suggestion in your persona's voice. Nothing is posted until you press
  **Send reply**.
- **Mark as done** closes a comment without answering. **Hide comment** hides it on Instagram or Facebook.
- YouTube linked with **Connect** is read-only: open the comment on YouTube to answer. TikTok does not share comment texts.
- Comments are deleted from the app after 90 days.

## 9. Follow results (Today and Dashboard)

- **Today** shows your numbers, what is waiting at each step, and what is left to connect.
- **Dashboard** shows reach and engagement for each network you connected. Post insights are collected
  1 hour, 1 day, 3 days and 7 days after posting.

## 10. More than one persona or account

Do you run several Instagram accounts, or several characters? Make a persona for each one.

1. Open **Settings → Personas & account**, type a name and click **Create and open**.
2. Connect its social accounts in **Settings → Connections**. Your AI keys already work there.
3. Switch at the top of the navigation bar. Everything on screen belongs to the persona shown there: trends, posts,
   comments and numbers.

- A persona holds one account per network. Scheduled posts of all personas go out, whichever one is open.
- When you have several, the post button says who posts, for example **Post now as Anna**.
- If you open another persona in a second browser tab, the first tab stops and asks which one to go on with. Nothing is
  sent from the wrong account.
- AI limits count for all your personas together, because they use the same key.
- You can have 10 personas. The **⋯** button beside a persona renames or deletes it.
- **Deleting is for good.** It removes the persona's posts, drafts, pictures, trends, comments, numbers and connected
  accounts from the app, and its scheduled posts never go out. Posts that are already published stay online. You type
  the name to confirm. To delete the persona that is open, open another one first. The very first persona of a
  self-hosted server cannot be deleted.

## 11. Storage and deleting your account

- **Settings → Storage** shows how much of your space is used (250 MB unless the operator of your server set another
  limit; all your personas share it) and your pictures and videos, largest first. Choose files and click **Delete files**.
  A file that an unpublished post needs cannot be deleted: discard the post first. Published posts stay online.
- **Settings → Personas & account → Delete account** deletes your account, all its personas and everything in them, for
  good. It asks for your password, and a login code if you use two-factor login. Also remove AI Persona's access in the
  settings of Instagram, Facebook, YouTube or TikTok.

## Good to know

- **Costs:** Gemini, Cloudflare and Meta usage counts against your own accounts and their free tiers or bills.
- **Language:** switch between English and Tiếng Việt in the navigation bar.
- **Privacy:** see the Terms of Service and Privacy Policy linked on the login page.
