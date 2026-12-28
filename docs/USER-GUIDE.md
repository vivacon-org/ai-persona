# Getting started with AI Persona

AI Persona helps you run an AI-generated Instagram and Facebook persona: it watches trends, writes ideas and captions,
makes images of your persona, and publishes or schedules the posts. In the **Calendar** you add your own pictures and videos and
approve them; each gets its own day. **Autopilot** can fill the empty days by itself. How to earn money with it is in [STRATEGY.md](STRATEGY.md).

Your account is private: your persona, media, posts, analytics and keys are visible only to you. Third-party services
(Gemini, Cloudflare, Meta, YouTube, TikTok) run on **your own accounts**, so their usage and limits are yours.

## 1. What you need before you start

| You need                                                                                 | Why                                                                             | Where to get it                                                                               |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| An **Instagram professional account** (Business or Creator)                              | Publishing, trends and insights                                                 | Instagram → Settings → Account type and tools → Switch to professional account                |
| A **Facebook Page** linked to that Instagram account                                     | Meta only allows publishing through a Page (no API posts to a personal profile) | Facebook → Pages → Create; then Instagram → Settings → Accounts Center → link the Page        |
| A **Google Gemini API key**                                                              | Writes ideas, prompts and captions                                              | [Google AI Studio](https://aistudio.google.com/apikey) → Create API key (free tier available) |
| _Optional:_ a **Cloudflare account** (account ID + API token with Workers AI permission) | Generates images of your persona                                                | Cloudflare dashboard → Workers AI; My Profile → API Tokens                                    |
| _Optional:_ a **YouTube channel** or **TikTok account**                                  | Analytics; YouTube also takes Shorts                                                 | —                                                                                             |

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
| **YouTube** _(optional)_               | Click **Connect** and choose your channel. Allow uploads too if you want to post Shorts.                                                                            | **Test** |
| **TikTok** _(optional)_                | Click **Connect** and approve access (read-only).                                                                                        | **Test** |

**Google Flow** can also make pictures and videos for the app, in your own Chrome. Under **Google Flow (your Chrome)**, download the
extension, press **Connect your browser** and paste the code into it, then show it the steps once. It works while the Flow tab is open and
uses your Flow credits, 30 jobs in 24 hours at most. Google may limit or close an account that looks automated: use a separate Google
Account. Step by step: [flow-bridge/README.md](../flow-bridge/README.md).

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

1. Pick a trending post. Your text AI looks at it and writes the prompt for **the same picture or video with your persona in it**, and a
   caption draft. Only the person changes: it never copies the face or identity of the person in the original post.
   - **The same means:** the same clothes and accessories, pose, place, objects, light, colors, framing and shape (as far as Instagram
     takes it: 4:5 to 1.91:1). Logos and text are left out. To change something, say so in the note ("make it a beach") or choose a
     style preset: a preset brings its own clothes, place and light.
   - **Several people in the original:** your persona takes the place of one of them, and the others stay, with new faces. To choose
     whose place she takes, say so in the note, such as "she is the one on the right".
   - **The AI works from words, not from the original file.** So the result comes very close, but small details such as a pattern or an
     object in the background can differ. Compare it with the reference in step 3, and correct the prompt or make another one.
   - Prompts written before this change stay as they are: press **Rewrite prompt**.
   - **The style of the original is kept:** phone snapshot, studio or film photo, black and white, comic, anime, painting, 3D and so on.
     To change it, say so in the note, such as "make it a phone photo". Only the costume or logo of a known character (film, game, comic)
     is replaced by an original design.
   - **Reels:** the AI watches the whole video with its sound and writes a shot list for your persona: for every shot the height
     and side of the camera, its distance in metres, what the picture cuts off, the background from left to right, the
     movements, timing and speech. Distances are estimates, and it can miss a cut: compare the list with the Reel before you
     use it.
   - **Generate video in the app** makes the Reel's first take only, up to its first cut. For the whole Reel use the prompt parts in Flow.
   - **Longer than 10 seconds:** the script comes in numbered parts, because one Flow clip is 10 seconds at most (12 parts at
     most). Make each part in Flow, join them in Flow or a video editor, add the music once, then upload the joined video.
   - **Instagram often does not share the video of a Reel.** The app then reads it from the public post when you write the
     prompt; there is nothing to install. You can also paste the link of another public Instagram Reel. It uses no login,
     so private posts do not work. Downloading may be against Instagram's terms, so use it only for videos you want to follow.
   - **When a download fails, or for a video from another network:** add the file (MP4 or MOV, 25 MB at most), for example a
     screen recording with sound. Links of other networks are not supported. Without the video the script is only a guess from the cover; Settings → Logs
     says why the download failed.
   - **No text on the video:** captions of the trend are left out, because video AI misspells text. Speech stays. Add text in
     Instagram if you want it.
2. Make the image: **generate** it with your image AI, or create it in Google Flow from the prompt and **upload** it.
3. Review the caption and hashtags.

## 7. Publish (Posts tab)

- **Post now** or **Schedule** a time. Photos, carousels, Reels and Stories are supported for Instagram and your
  Facebook Page; the app checks each format's rules before posting.
- If one platform fails, a retry only posts to the ones that did not succeed.
- Sometimes a network takes a post, but its answer never arrives. The app checks by itself where it can. If it cannot tell, open the
  post under **Failed**, look at the network, and press **It is online** or **It is not online**. Until then it is not sent again, so
  nothing is posted twice.

- **YouTube** takes vertical videos only (they become Shorts). A channel you linked earlier has to be connected again once, to
  allow uploads.
- **Labels:** every post tells the network that it is **AI-generated**; keep that on, because Instagram stops recommending
  realistic AI posts without it. Turn on **Paid partnership** when a brand pays you. Facebook takes the AI label from the app
  only for Reels and video Stories, and never the paid label: the editor reminds you to add it on Facebook.
- Also turn on, by hand and once, the "AI-generated profile" label in Instagram and the matching label of your Facebook Page. No
  app can do that for you.

## 8. Plan your week (Calendar tab)

The calendar shows two weeks: what went out, what goes out, and which days have **no post** yet.

### Your own pictures and videos

1. **On weekdays, add what you made.** Drop pictures and videos (for example from Google Flow) into **Waiting for your yes**. Each
   file becomes one post. The text AI looks at it and writes the caption and the hashtags. Nothing goes out yet.
2. **At the weekend, look at them.** **Edit** or **Discard** what you do not like, then press **Approve** or **Approve all**.
3. **The app chooses the day.** Every approved post gets the next day that has no post, at your posting time. When all of the next
   7 days have one, further posts use your other posting times, or the week after.
4. Click a post in the calendar to see it. **Cancel schedule** there makes it wait for your yes again.

- **Posting times** are at the bottom of the page (19:00 when you change nothing). **Use my best hours** takes the hours whose
  posts reached the most people; it needs 3 published posts with insights.
- **The app must be running when a post is due.** On Cloudflare it always is. With `npm start` your computer has to be on, and
  Meta must be able to fetch your files from the internet (`PUBLIC_MEDIA_BASE_URL`); the page says so when automatic posting is
  off. Posts your computer missed go out together when you start the app again.

### Make a post now: one click

Press **Make a post now** at the top. The page shows where the post is: Trends → Idea → Picture (then Video for a clip) →
Watermark → Quality check → Caption → **Ready for your yes**. Then press **Approve**, **Edit**, **Make another one** or
**Reject**. It works while Autopilot is off, makes one post at a time, and never publishes without your yes.

- It needs a text AI, a network, and accounts or hashtags in Trends.
- **Without an image AI it stops at Picture, and you make the picture for free.** A free Gemini key makes no pictures and no videos.
  Press **Copy the prompt and open Google Flow**, make it there with your saved character, and drop it on the page. The app
  takes off the mark, checks it and writes the caption. The same works for a video: choose **Video** before you start.
- **Watermark** removes marks the app knows, such as the star of Google Flow, on your computer and without AI. The step is there
  only with `npm start`, for the owner's persona, and needs FFmpeg. On Cloudflare it is left out.
- **A trend with several pictures becomes a carousel**, with a picture for each picture and a video for each video, 5 slides at
  most. The page says which slide it is at. All slides show the same outfit, place and light.
  - Slides you make yourself: each missing slide has its own prompt and its own place for the file. Add one or several, then
    press **Go on with these files**. A picture works in place of a video too.
  - **Leave out the missing slides** makes the post from the slides that are done.
  - **Make another one** asks whether to make the whole carousel again or only one slide.
  - Instagram takes pictures and videos mixed and cuts all slides to the shape of the first one. A Facebook Page takes pictures
    only, so a carousel with a video is not posted there.
- When the AI has no quota left, the post waits and goes on within an hour while the app runs, or when you press **Retry**. **Stop** gives up
  this idea.

### Autopilot: posts for the days that are still empty

Tick **Autopilot** under the posting times. It picks a new trend, writes an original idea, makes the picture or video, lets an AI
check it, writes the caption and shows you the post. It works on the next two days and leaves days alone that have a post.

1. It needs a text AI, an image AI, a network, and accounts or hashtags in Trends. Videos also need a **video AI** (Gemini with
   billing turned on; the free Gemini key makes no pictures and no videos). Pin 2 to 4 good pictures of your persona: they decide
   how much she looks like herself.
2. Choose photos, videos or both, a style and your wishes. One or two good posts a day are enough.
3. Its posts wait for your yes too, with a score and what the check found. **Approve**, **Edit**, **Make another one** with a
   wish, or **Reject**. A rejected trend is not suggested again.

- **Nothing goes out without your yes.** A post you did not approve in time moves to the next free time.
- You can choose to post what passes the check without asking (75 of 100 or more). The check is an AI and misses mistakes such
  as a sixth finger, so approve by hand until you trust the results.
- A weak picture is made again, 3 times at most. A video is made only from a picture that passed, once per post.
- A trend with several pictures becomes a carousel of 5 slides at most, and each slide costs as much as a photo or a video. With
  **Photos** chosen, it has pictures only.
- **What it costs** (your own keys, prices of December 2026): a photo with Gemini about $0.05 to $0.15, a video about $0.35 to
  $0.85, or $0.55 to $1.45 with **Pictures and videos: Best** in Settings. Pictures from Cloudflare in standard quality cost
  less than a cent, and a small number a day is free.

## 9. Answer comments (Inbox tab)

- Comments from Instagram, your Facebook Page and YouTube, and Instagram mentions, are in one list. They arrive within
  seconds when the server has Meta's instant comments turned on, otherwise every hour; **Refresh** checks now.
- Filter by **Lead** (asks to buy or work together), **Question**, **Spam** or network. This is a quick guess from the
  words, used only for sorting: nothing is hidden or answered by itself.
- Write a reply, or press **Draft with AI** for a suggestion in your persona's voice. Nothing is posted until you press
  **Send reply**.
- **Mark as done** closes a comment without answering. **Hide comment** hides it on Instagram or Facebook.
- The app cannot answer YouTube comments: open the comment on YouTube to answer. TikTok does not share comment texts.
- Comments are deleted from the app after 90 days.

## 10. Earn money (Earn tab)

**This tab does not pay you. Shops and brands do.** It keeps their links, puts them where followers can click, and shows which
ones work:

1. Join the partner (affiliate) programme of a shop, or agree on a deal with a brand. They give you a link that is only yours.
2. **Offers:** save that link here. Your own product works too.
3. **Link page:** publish the page with your offers and put its address in your Instagram and YouTube profile, because links
   in an Instagram caption cannot be clicked. The page says that your persona is AI-generated and which links are ads.
4. **In a post:** choose the offer in the editor under **Promotes**. The AI then writes a caption that starts with #ad.
   Autopilot can do it in every 3rd, 5th or 10th post.
5. A follower opens the link page, clicks and buys. The shop pays you, to the account you gave the shop.
6. **Earnings:** type in what each offer paid per month. Networks and shops do not report it to the app. Next to the views and
   clicks you see which offer is worth another post.

- With few followers there are few clicks, so expect nothing in the first weeks. See [STRATEGY.md](STRATEGY.md).
- Your persona is not a real person: she must not say that she tried or felt a product.

## 11. Follow results (Today and Dashboard)

- **Today** shows your numbers, what is waiting at each step, and what is left to connect.
- **Dashboard** shows reach and engagement for each network you connected. Post insights are collected
  1 hour, 1 day, 3 days and 7 days after posting.

## 12. More than one persona or account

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

## 13. Storage and deleting your account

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
