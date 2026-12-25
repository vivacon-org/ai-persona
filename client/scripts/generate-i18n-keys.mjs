import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { format, resolveConfig } from "prettier";

const catalogDirectory = new URL("../src/shared/i18n/", import.meta.url);
const outputFile = new URL("keys.ts", catalogDirectory);
const english = JSON.parse(await readFile(new URL("en-us.json", catalogDirectory), "utf8"));
const vietnamese = JSON.parse(await readFile(new URL("vi.json", catalogDirectory), "utf8"));

// Give names to symbols and distinguish labels that would generate the same name.
const names = {
  "The post may already be online on {{value1}}. Look there, then choose:": "POST_MAY_BE_ONLINE",
  "It is online": "IT_IS_ONLINE",
  "It is not online": "IT_IS_NOT_ONLINE",
  "No clear answer came back. Check there before you try again.": "SERVER_NO_CLEAR_ANSWER",
  "Could not be reached. Nothing was posted, so you can try again.": "SERVER_NOT_REACHED_SAFE",
  "Not posted: the app stopped before this network.": "SERVER_STOPPED_BEFORE",
  "Not posted": "SERVER_NOT_POSTED",
  "There is nothing to say about this network.": "SERVER_NOTHING_TO_SETTLE",
  "Say first whether this post is already online on {{value1}}.": "SERVER_SAY_IF_ONLINE",
  "Instagram could not publish the media. Nothing was posted, so you can try again.": "SERVER_INSTAGRAM_NOT_POSTED",
  "YouTube did not get the whole video. Nothing was posted, so you can try again.": "SERVER_YOUTUBE_NOT_POSTED",
  "This server cannot send emails. Ask whoever runs it to reset your password.": "SERVER_CANNOT_EMAIL",
  "This service has no API. The extension works in your own Chrome, in the tab where you are signed in, and only while that tab is open. The service may limit or close an account that looks automated, so use a separate one.":
    "BROWSER_LINK_EXPLAINED",
  "Download the extension and unzip it. Open chrome://extensions in Chrome, turn on Developer mode, press Load unpacked and choose the folder.":
    "BROWSER_STEP_INSTALL",
  "Press Connect your browser, copy the code and paste it into the extension.": "BROWSER_STEP_CODE",
  "Open the service in Chrome, show the extension the steps once, and turn it on in that tab.": "BROWSER_STEP_TEACH",
  "Paste this code into the extension. It is shown only once and works for this persona only.": "BROWSER_CODE_ONCE",
  "The code in use stops working. Make a new one?": "BROWSER_CODE_REPLACE",
  "No tab is ready: open the service in Chrome and turn on the extension": "BROWSER_NO_TAB",
  "Paused: {{value1}}": "BROWSER_PAUSED",
  "{{value1}} of {{value2}} jobs used in 24 hours": "BROWSER_JOBS_USED",
  "Connect your browser for {{value1}} in Settings → Connections.": "SERVER_BROWSER_NOT_LINKED",
  "{{value1}} is paused: {{value2}} Look at its tab, then press Resume in the extension.": "SERVER_BROWSER_PAUSED",
  "No {{value1}} tab is ready for jobs. Open it in Chrome and turn on the extension in that tab.":
    "SERVER_BROWSER_NO_TAB",
  "The limit of {{value1}} jobs in 24 hours is reached for {{value2}}.": "SERVER_BROWSER_LIMIT",
  "{{value1}} did not start in time. Look at its tab, then try again.": "SERVER_BROWSER_LATE",
  "{{value1}} tab connected, {{value2}} of {{value3}} jobs used in 24 hours": "SERVER_BROWSER_READY",
  "Slide {{value1}}": "SLIDE_VALUE1",
  "Slide {{value1}} of {{value2}}": "SLIDE_OF",
  "Slide {{value1}}: {{value2}}": "SLIDE_PROBLEM",
  "You can make the missing slides yourself for free: copy each prompt, use it with your character in Google Flow, and add each result to its slide. A picture and a video both work. The app does the rest.":
    "OWN_SLIDES_EXPLAINED",
  "Add a file for slide {{value1}}": "ADD_OWN_SLIDE",
  "Drop the picture or video here or click to choose": "DROP_OWN_SLIDE",
  "Go on with these files ({{value1}})": "GO_ON_WITH_FILES",
  "Leave out the missing slides": "LEAVE_OUT_SLIDES",
  "What to make again": "REDO_WHICH",
  "The whole carousel": "WHOLE_CAROUSEL",
  "This post has no such slide.": "SERVER_NO_SUCH_SLIDE",
  "{{value1}} does not take this kind of post or these files. Take it off this post.": "NETWORK_REFUSES_POST",
  "Add a picture or a video first.": "SERVER_ADD_FILE_FIRST",
  "No slide is finished yet.": "SERVER_NO_FINISHED_SLIDE",
  "You can make this picture yourself for free: copy the prompt, use it with your character in Google Flow, and add the picture here. The app does the rest.":
    "OWN_PICTURE_EXPLAINED",
  "You can make this video yourself for free: copy the prompt, use it with your character in Google Flow, and add the video here. The app does the rest.":
    "OWN_VIDEO_EXPLAINED",
  "Copy the prompt and open Google Flow": "COPY_PROMPT_OPEN_FLOW",
  "Prompt copied. Paste it in Google Flow, then add the result here.": "PROMPT_COPIED_ADD_HERE",
  "Show the prompt": "SHOW_PROMPT",
  "Add your own picture": "ADD_OWN_PICTURE",
  "Add your own video": "ADD_OWN_VIDEO",
  "Drop the picture here or click to choose": "DROP_OWN_PICTURE",
  "Drop the video here or click to choose": "DROP_OWN_VIDEO",
  "This post needs a picture.": "SERVER_NEEDS_PICTURE",
  "This post needs a video.": "SERVER_NEEDS_VIDEO",
  "This post does not need a file now.": "SERVER_NEEDS_NO_FILE",
  "This post is being worked on. Try again in a moment.": "SERVER_POST_IN_WORK",
  "Google makes no pictures or videos with a free Gemini key. Turn on billing for the key, or connect another AI for them in Settings → Connections.":
    "SERVER_GEMINI_KEY_FREE",
  "A watermark it knows is removed on this computer, without AI.": "MAKE_POST_NOW_WATERMARK",
  "Make a post now": "MAKE_POST_NOW",
  "Make another post now": "MAKE_ANOTHER_POST_NOW",
  "One click: Autopilot takes a trend, makes the picture or video, checks the quality and writes the caption. A trend with several pictures becomes a carousel. You only look at it and approve.":
    "MAKE_POST_NOW_EXPLAINED",
  "Photo or video": "PHOTO_OR_VIDEO",
  Idea: "STAGE_IDEA",
  Picture: "STAGE_PICTURE",
  "Quality check": "STAGE_CHECK",
  "Ready for your yes": "STAGE_READY",
  "Reading the newest trends": "STEP_READING_TRENDS",
  "Looking for a watermark": "STEP_REMOVING_WATERMARK",
  "A watermark was removed.": "WATERMARK_STEP_REMOVED",
  "The watermark step did not work. Look at the corners of the picture yourself.": "WATERMARK_STEP_FAILED",
  "Your post is ready: look at it": "POST_READY_LOOK",
  "A post is being made already.": "POST_BEING_MADE_ALREADY",
  Calendar: "CALENDAR",
  "Add pictures and videos, say yes to the good ones, and each one gets its own day.": "CALENDAR_DESCRIPTION",
  "{{value1}} of the next 7 days have a post.": "DAYS_WITH_POST_VALUE1",
  "No post": "DAY_WITHOUT_POST",
  "Earlier weeks": "EARLIER_WEEKS",
  "Later weeks": "LATER_WEEKS",
  "This week": "THIS_WEEK",
  "Add pictures and videos": "ADD_MEDIA",
  "Drop your files here or click to choose. Each file becomes one post, and the AI writes its caption.":
    "ADD_MEDIA_HINT",
  "Adding {{value1}} of {{value2}}…": "ADDING_VALUE1_OF_VALUE2",
  "Added: {{value1}}. Look at them below and approve the good ones.": "ADDED_VALUE1",
  "Added, but the AI could not write a caption: {{value1}}": "ADDED_WITHOUT_CAPTION_VALUE1",
  "Approve all ({{value1}})": "APPROVE_ALL_VALUE1",
  "Posts planned: {{value1}}": "POSTS_PLANNED_VALUE1",
  "Gets the next free day when you approve it": "GETS_NEXT_FREE_DAY",
  "Nothing waits for you.": "NOTHING_WAITS_FOR_YOU",
  "Use my best hours": "USE_BEST_HOURS",
  "Not enough numbers yet: this needs 3 published posts with insights.": "BEST_HOURS_UNKNOWN",
  "Posting times and Autopilot": "AUTOPILOT_SETTINGS",
  "Autopilot: make posts for the days that are still empty": "AUTOPILOT_ON",
  "Autopilot looks for a trend, makes the picture or video, checks it and writes the caption, two days ahead. It uses your image AI.":
    "AUTOPILOT_EXPLAINED",
  "Videos (need an AI key with billing)": "MAKE_VIDEOS",
  "How this earns money": "EARN_HOW",
  "Join the partner programme of a shop, or agree on a deal with a brand. They give you a link.": "EARN_STEP_LINK",
  "Save that link here as an offer, and put your link page in the persona's profile.": "EARN_STEP_SAVE",
  "Choose the offer in a post. The AI writes the caption and marks it as an ad.": "EARN_STEP_POST",
  "When a follower buys through the link, the shop or brand pays you. This app never pays out money.": "EARN_STEP_PAID",
  "Type in what you got, so you see which offers are worth another post.": "EARN_STEP_TRACK",
  "Posts to approve": "POSTS_TO_APPROVE",
  "Waiting for your yes": "WAITING_FOR_YOUR_YES",
  "Being made": "BEING_MADE",
  "Did not work": "DID_NOT_WORK",
  "Quality {{value1}}/100": "QUALITY_VALUE1",
  "The quality check found:": "CHECK_FOUND",
  "Writing the idea": "STEP_WRITING_IDEA",
  "Making the picture": "STEP_MAKING_PICTURE",
  "Checking the picture": "STEP_CHECKING_PICTURE",
  "Making the clip, this takes minutes": "STEP_MAKING_CLIP",
  "Checking the clip": "STEP_CHECKING_CLIP",
  "Writing the post": "STEP_WRITING_POST",
  "Goes on within an hour": "AUTOPILOT_NEXT_TRY",
  "No connected network takes this post. Connect one in Settings, or choose it here with Edit.": "NO_NETWORK_FOR_POST",
  Reject: "REJECT",
  "Reject this post? It is deleted with its picture or video, and its trend is not suggested again.": "REJECT_POST_ASK",
  "Make another one": "MAKE_ANOTHER_ONE",
  "What should be different? (optional)": "WHAT_SHOULD_BE_DIFFERENT",
  "The idea stays, the picture or video is made again. Your AI provider charges for it again.": "REDO_COSTS_AGAIN",
  "Goes out {{value1}}": "GOES_OUT_VALUE1",
  "Nothing here yet. Autopilot looks for a new trend every hour and makes the posts of the next two days.":
    "AUTOPILOT_NOTHING_YET",
  "Automatic publishing is off in Settings, so approved posts cannot go out.": "AUTOPILOT_NEEDS_PUBLISHING",
  "Before a post goes out": "BEFORE_POSTING",
  "I approve every post": "APPROVAL_ASK",
  "Post what passes the quality check, ask me about the rest": "APPROVAL_AUTO",
  "The check is an AI and misses mistakes. Posts then go out on your real accounts without anybody looking. Approve by hand until you trust the results.":
    "APPROVAL_AUTO_RISK",
  "What to make": "WHAT_TO_MAKE",
  Photos: "MAKE_PHOTOS",
  "Photos and videos in turn": "MAKE_BOTH",
  "Post every day at": "POST_EVERY_DAY_AT",
  "Time {{value1}}": "TIME_VALUE1",
  "Remove time {{value1}}": "REMOVE_TIME_VALUE1",
  "Add a time": "ADD_TIME",
  "Times in {{value1}}.": "TIMES_ARE_IN_ZONE",
  "One or two good posts a day are enough: networks do not pay for content that looks mass-produced.": "FEW_POSTS_PAY",
  Style: "STYLE_OF_POSTS",
  "From the trend": "STYLE_FROM_TREND",
  "Wishes for every post (optional)": "WISHES_FOR_POSTS",
  "E.g. she runs a small plant shop in Da Lat; no alcohol; captions in Vietnamese": "WISHES_EXAMPLE",
  "Promote my offers (from Earn)": "PROMOTE_YOUR_OFFERS",
  Never: "PROMOTE_NEVER",
  "In 1 of every {{value1}} posts, marked as an ad": "PROMOTE_EVERY_VALUE1",
  "Videos of the persona (AI)": "FEATURE_VIDEO_AI",
  "Generate video": "GENERATE_VIDEO",
  "Making the first frame": "MAKING_FIRST_FRAME",
  "The video is ready.": "VIDEO_IS_READY",
  "a clip takes a few minutes and costs more than a picture": "CLIP_TAKES_MINUTES",
  "Choose 1 to 3 times of the day.": "SERVER_CHOOSE_TIMES",
  "This post was already decided on.": "SERVER_ALREADY_DECIDED",
  "This post changed meanwhile. Reload the page.": "SERVER_POST_CHANGED",
  "This post no longer exists.": "SERVER_POST_GONE",
  "This post is gone. Make another one.": "SERVER_POST_DELETED",
  "A part of this post is missing. Make another one.": "SERVER_POST_INCOMPLETE",
  "None of {{value1}} pictures was good enough to become a video.": "SERVER_NO_GOOD_PICTURE",
  "No new photo in Trends to start from. Add accounts or hashtags there.": "SERVER_NO_NEW_PHOTO",
  "No new Reel in Trends to start from. Add accounts or hashtags there.": "SERVER_NO_NEW_REEL",
  "AI quota used up: {{value1}}": "SERVER_QUOTA_USED_UP",
  "The networks may not allow this": "SERVER_MAYBE_FORBIDDEN",
  "Stopped half way too often. Try again, or look at the app log in Settings.": "SERVER_STOPPED_TOO_OFTEN",
  Earn: "EARN",
  "What your persona recommends, its public link page, and what it brings in.": "EARN_DESCRIPTION",
  "Link page views": "LINK_PAGE_VIEWS",
  "Clicks on offers": "CLICKS_ON_OFFERS",
  "Earned this month": "EARNED_THIS_MONTH",
  "Last {{value1}} days": "LAST_VALUE1_DAYS",
  Offers: "OFFERS",
  "Add offer": "ADD_OFFER",
  "Edit offer": "EDIT_OFFER",
  "No offers yet. Add a product you get a commission for, a brand that pays you, or something of your own. Then choose it in a post.":
    "NO_OFFERS_YET",
  "Name of the offer": "OFFER_NAME",
  "How you earn": "OFFER_HOW_YOU_EARN",
  "Affiliate: a commission for each sale": "OFFER_AFFILIATE_LONG",
  "Sponsored: a brand pays for the post": "OFFER_SPONSORED_LONG",
  "Own product or service": "OFFER_OWN_LONG",
  Affiliate: "OFFER_AFFILIATE",
  Sponsored: "OFFER_SPONSORED",
  "Own product": "OFFER_OWN",
  "Link of the offer": "OFFER_LINK",
  "Facts about it": "OFFER_FACTS",
  "Visitors see this, and the AI writes captions from it. Write only what is true: the AI is told to add nothing.":
    "OFFER_FACTS_HINT",
  "Promo code (optional)": "OFFER_CODE",
  "Show on the link page": "OFFER_SHOW_ON_PAGE",
  "Not on the page": "OFFER_NOT_ON_PAGE",
  "Clicks: {{value1}}": "OFFER_CLICKS_VALUE1",
  "Posts: {{value1}}": "OFFER_POSTS_VALUE1",
  "Add earnings": "ADD_EARNINGS",
  "Its clicks and earnings are deleted too. Posts that promote it stay as they are.": "DELETE_OFFER_LOSES",
  "Earned with {{value1}}": "EARNED_WITH_VALUE1",
  Month: "MONTH",
  Currency: "CURRENCY",
  Amount: "AMOUNT",
  "Copy it from the shop's or brand's report. One amount per month: saving again replaces it, and 0 removes it.":
    "EARNINGS_HINT",
  "Link page": "LINK_PAGE",
  "Saved. The page is online.": "LINK_PAGE_ONLINE",
  "Put this link in the persona's profile on each network.": "LINK_PAGE_IN_PROFILE",
  "A post cannot hold a link, but a profile can. This page lists your offers and counts views and clicks.":
    "LINK_PAGE_EXPLAINED",
  Address: "LINK_PAGE_ADDRESS",
  "A short text (optional)": "LINK_PAGE_ABOUT",
  "Published: anybody with the link can open it": "LINK_PAGE_PUBLISHED",
  "The page says that the persona is AI-generated and which links are advertising.": "LINK_PAGE_SAYS_AI",
  Promotes: "POST_PROMOTES",
  "(an offer from Earn; AI captions then mention it and say it is an ad)": "POST_PROMOTES_HINT",
  Nothing: "POST_PROMOTES_NOTHING",
  "An offer that was deleted": "POST_PROMOTES_UNKNOWN",
  Labels: "POST_LABELS",
  "(sent to the network with the post)": "POST_LABELS_HINT",
  "AI-generated": "LABEL_AI_GENERATED",
  "Paid partnership": "LABEL_PAID_PARTNERSHIP",
  "The AI label is off. Instagram stops recommending realistic AI posts without it, and can stop recommending the whole account.":
    "CHECK_AI_LABEL_OFF",
  "Facebook takes the AI label from this app only for Reels and video Stories. Add it to this post on Facebook after posting.":
    "CHECK_AI_LABEL_FACEBOOK",
  "Facebook does not take the paid partnership label from this app. Add it to this post on Facebook after posting.":
    "CHECK_PARTNERSHIP_FACEBOOK",
  "This post promotes an offer you earn from, but the caption does not say so. Start it with #ad.": "CHECK_HIDDEN_AD",
  "Followers cannot open this offer yet: publish your link page in Earn and show the offer on it.":
    "CHECK_OFFER_UNREACHABLE",
  "This offer no longer exists.": "SERVER_OFFER_GONE",
  "Use 3 to 30 letters, numbers, dots, dashes or underscores for the address.": "SERVER_LINK_ADDRESS_FORMAT",
  "This address is taken. Choose another one.": "SERVER_LINK_ADDRESS_TAKEN",
  "Give the page a name.": "SERVER_LINK_PAGE_NAME",
  "Give the offer a name.": "SERVER_OFFER_NAME",
  "Paste the whole link, starting with https://": "SERVER_OFFER_LINK",
  "Choose a month.": "SERVER_EARNING_MONTH",
  "Use a currency code of 3 letters, like USD.": "SERVER_EARNING_CURRENCY",
  "Enter an amount of 0 or more.": "SERVER_EARNING_AMOUNT",
  "You can have {{value1}} offers. Delete one first.": "SERVER_OFFER_LIMIT",
  "Too long: max {{value1}} characters": "SERVER_TEXT_TOO_LONG",
  Details: "DASHBOARD_DETAILS",
  Dashboard: "DASHBOARD",
  "No posts yet.": "DASHBOARD_EMPTY",
  "Loading paused after three pages with no new matches. Refresh or change the filters to continue.": "TRENDS_PAUSED",
  "Prompts, captions and replies (AI)": "FEATURE_TEXT_AI",
  "Pictures of the persona (AI)": "FEATURE_IMAGE_AI",
  "Following trends": "FEATURE_TRENDS",
  "Publishing posts": "FEATURE_PUBLISH",
  "Numbers of your posts": "FEATURE_ANALYTICS",
  "Comments and mentions": "FEATURE_INBOX",
  "Automatic ({{value1}})": "AUTOMATIC_NOW",
  "{{value1}} (not connected)": "NAME_NOT_CONNECTED",
  Works: "FEATURE_READY",
  "Needs a connection": "FEATURE_NOT_READY",
  "To use this, connect one of these in Settings: {{value1}}.": "CONNECT_ONE_OF",
  "{{value1}} is chosen for this but is not connected. Connect it, or choose another provider in Settings.":
    "CHOSEN_NOT_CONNECTED",
  "{{value1}} is not connected yet.": "NETWORK_NOT_CONNECTED",
  "{{value1}} is not connected. Connect it in Settings → Connections, or take it off this post.":
    "NETWORK_NOT_CONNECTED_POST",
  "Delete {{value1}}?": "DELETE_PERSONA_TITLE",
  "Everything of this persona in this app is deleted for good: posts, drafts, pictures, trends, comments, numbers and connected accounts. This cannot be undone.":
    "DELETE_PERSONA_LOSES",
  "Posts that are already published stay online, and your AI keys keep working for your other personas.":
    "DELETE_PERSONA_KEEPS",
  "Scheduled posts that will never go out: {{value1}}": "SCHEDULED_POSTS_LOST",
  "Type {{value1}} to confirm": "TYPE_VALUE1_TO_CONFIRM",
  "Delete for good": "DELETE_FOR_GOOD",
  "Deleting…": "DELETING",
  "More for {{value1}}": "MORE_FOR_VALUE1",
  "Open another persona first, then delete this one.": "OPEN_ANOTHER_PERSONA_FIRST",
  "{{value1}} was deleted.": "PERSONA_WAS_DELETED",
  "This persona is open. Open another one first, then delete it.": "SERVER_PERSONA_IS_OPEN",
  "This is the server's first persona. The watermark tool and the server's own files belong to it, so it cannot be deleted.":
    "SERVER_FIRST_PERSONA",
  "A post of this persona is going out right now. Try again in a few minutes.": "SERVER_POST_GOING_OUT",
  "Two-factor login": "TWO_FACTOR_LOGIN",
  "After the password, login also asks for a code from an app on your phone. A stolen password alone is then useless.":
    "TWO_FACTOR_EXPLAINED",
  Off: "TWO_FACTOR_IS_OFF",
  "Turn on two-factor login": "TURN_ON_TWO_FACTOR",
  "Turn off two-factor login": "TURN_OFF_TWO_FACTOR",
  "Two-factor login is off now.": "TWO_FACTOR_NOW_OFF",
  "Recovery codes left: {{value1}}": "RECOVERY_CODES_LEFT",
  "Scan this with an authenticator app (Google Authenticator, 1Password, ...), then enter the code it shows.":
    "SCAN_WITH_AUTHENTICATOR",
  "QR code for the authenticator app": "TWO_FACTOR_QR_CODE",
  "Cannot scan it? Enter this key in the app:": "TYPE_KEY_INSTEAD",
  "Code from the app": "CODE_FROM_APP",
  "Code from the app, or a recovery code": "CODE_OR_RECOVERY_CODE",
  "Save these recovery codes somewhere safe. Each one logs you in once if you lose your phone. They are not shown again.":
    "SAVE_RECOVERY_CODES",
  "I saved them": "SAVED_MY_CODES",
  "Enter the code from your authenticator app.": "ENTER_LOGIN_CODE",
  "Log out other devices": "LOG_OUT_OTHER_DEVICES",
  "Other devices are logged out.": "OTHER_DEVICES_LOGGED_OUT",
  "Changing it logs out your other devices.": "PASSWORD_ROW_HINT",
  "End every login except this one, for example after you lose a phone.": "OTHER_DEVICES_HINT",
  "Every other browser and device has to log in again. This one stays logged in.": "LOG_OUT_OTHERS_ASK",
  "To come back you need to log in again.": "LOG_OUT_ASK",
  "Too many requests. Wait a minute and try again.": "TOO_MANY_REQUESTS",
  "Every run on this list, newest first. Runs on removed files are kept for a year.": "ATTEMPT_HISTORY_HINT",
  "No attempts yet. Each run shows up here.": "NO_ATTEMPTS_YET",
  "Show log of {{value1}}": "SHOW_LOG_OF_VALUE1",
  "Hide log of {{value1}}": "HIDE_LOG_OF_VALUE1",
  "The server stopped during this attempt.": "SERVER_STOPPED_DURING_ATTEMPT",
  "Continue in the window that opened.": "CONTINUE_IN_OPENED_WINDOW",
  "Getting the video of the Reel": "GETTING_THE_REEL",
  "a video takes longer than an image": "VIDEO_TAKES_LONGER",
  "Drop the Reel's video here, or click to choose it (MP4 or MOV, 25 MB at most)": "DROP_REEL_VIDEO",
  "The AI will watch {{value1}}": "AI_WILL_WATCH_FILE",
  "This video is {{value1}} s, longer than one Flow clip. Its script has {{value2}} parts: make each one in Flow, in order.":
    "VIDEO_NEEDS_PARTS",
  "Join the parts into one video, then add it in step 3. When a part goes on from the one before, start it from the last frame of that clip.":
    "JOIN_PARTS_HINT",
  "Music to add once, over the joined video: {{value1}}": "MUSIC_FOR_VIDEO",
  "Part {{value1}} of {{value2}}": "PART_OF_VIDEO",
  "Copy part {{value1}}": "COPY_PART",
  "Link of the video": "VIDEO_LINK",
  "Instagram does not share this video file, so the app downloads it from the public post when you write the prompt. You can also add a link or the file yourself.":
    "DOWNLOADS_REEL",
  "This prompt is a guess from the cover: the video could not be downloaded (Settings → Logs says why). Add a link or the video file and rewrite the prompt to follow the real script.":
    "DOWNLOAD_FAILED",
  "Paste the link of a public Instagram Reel": "PASTE_SHORT_LINK",
  "Loading the video…": "LOADING_THE_VIDEO",
  "The video could not be loaded here. Open the original post to watch it.": "VIDEO_NOT_SHOWN_HERE",
  "Instagram does not share this video. To rewrite the script, add the link or the file again.": "ADD_VIDEO_AGAIN",
  "No video file? Open the original post on your phone, record the screen with sound, and add the recording here.":
    "SCREEN_RECORDING_HINT",
  "Instagram shares only the cover of this Reel, not the video, so the AI would have to guess what happens. Add a link or the video file to follow the real script.":
    "ONLY_COVER_SHARED",
  "This prompt is a guess from the cover: the AI could not get the video. Add a link or the video file and rewrite the prompt to follow the real script.":
    "WRITTEN_FROM_COVER",
  "This reference is a Reel: the AI watches and listens to it, then writes the same video for your persona (9:16, in parts when it is longer than 10 s). In Google Flow, make a video, not an image, then drop the MP4 here (25 MB at most). Videos are posted by hand for now.":
    "AI_WATCHES_REEL",
  Storage: "STORAGE",
  "Storage used": "STORAGE_USED",
  "All personas of your account share this space. This persona uses {{value1}}.": "STORAGE_SHARED",
  "No pictures or videos stored yet.": "STORAGE_EMPTY",
  "Largest files first": "LARGEST_FILES_FIRST",
  "{{value1}} chosen · {{value2}}": "FILES_CHOSEN",
  "Clear selection": "CLEAR_SELECTION",
  "Delete files": "DELETE_FILES",
  "Files to delete for good: {{value1}} ({{value2}}). They also leave Studio and the character gallery. Posts that are already published stay online.":
    "DELETE_FILES_ASK",
  "Files deleted: {{value1}}": "FILES_DELETED",
  "Files deleted: {{value1}} of {{value2}}. The others are needed by a post or could not be deleted.":
    "FILES_PARTLY_DELETED",
  "In an unpublished post": "IN_UNPUBLISHED_POST",
  "A post that is not published yet needs this file. Discard the post first.": "UNPUBLISHED_POST_NEEDS_FILE",
  "Discarded, deleted soon": "DISCARDED_FILE",
  Temporary: "TEMPORARY_FILE",
  "Delete account": "DELETE_ACCOUNT",
  "Deletes your account, all its personas and everything stored in them.": "DELETE_ACCOUNT_HINT",
  "Your account and everything in it is deleted for good: login, posts, drafts, pictures, connected accounts and settings of {{value1}}. This cannot be undone.":
    "DELETE_ACCOUNT_LOSES",
  "Posts that are already published stay online. Remove AI Persona's access in the settings of each social network too.":
    "DELETE_ACCOUNT_KEEPS",
  "This account runs the server, so it cannot be deleted here.": "SERVER_ACCOUNT_KEPT",
  "A post is going out right now. Try again in a few minutes.": "SERVER_POST_GOING_NOW",
  "Your storage is full. Delete files you no longer need in Settings → Storage.": "SERVER_STORAGE_FULL",
  "Opening the sign-in page…": "OPENING_SIGN_IN_PAGE",
  "You can close this window.": "CLOSE_THIS_WINDOW",
  "Untitled post": "DASHBOARD_UNTITLED",
  "Chart metric": "DASHBOARD_METRIC",
  "No metric readings yet.": "DASHBOARD_NO_METRICS",
  Likes: "DASHBOARD_LIKES",
  Reactions: "DASHBOARD_REACTIONS",
  Comments: "DASHBOARD_COMMENTS",
  Saves: "DASHBOARD_SAVES",
  "Social accounts": "SOCIAL_ACCOUNTS",
  "This integration is turned off.": "INTEGRATION_IS_OFF",
  On: "INTEGRATION_ON",
  Linked: "SOCIAL_LINKED",
  Unlinked: "SOCIAL_UNLINKED",
  Connect: "SOCIAL_CONNECT",
  Reconnect: "SOCIAL_RECONNECT",
  "Remove link": "SOCIAL_REMOVE_LINK",
  "Account linked.": "SOCIAL_ACCOUNT_LINKED",
  "This sign-in request expired. Start again from Settings.": "SOCIAL_SIGN_IN_EXPIRED",
  "Account access was declined.": "SOCIAL_ACCESS_NOT_GRANTED",
  "The selected Google account has no YouTube channel.": "SOCIAL_NO_YOUTUBE_CHANNEL",
  "Could not link the account. Check the provider configuration and try again.": "SOCIAL_LINK_FAILED",
  "Configure the provider on the server and register this callback URL.": "SOCIAL_CONFIGURE_PROVIDER",
  "TikTok requires an HTTPS callback. Set the HTTPS app URL on the server.": "SOCIAL_TIKTOK_HTTPS",
  "♥": "LIKES_ICON",
  "💬": "COMMENTS_ICON",
  "#hashtag": "HASHTAG_WITH_HASH",
  ") for": "FOR_AFTER_PARENTHESIS",
  "+ New post": "NEW_POST_WITH_PLUS",
  active: "ACTIVE_LOWERCASE",
  Lead: "INBOX_LEAD",
  Question: "INBOX_QUESTION",
  Spam: "INBOX_SPAM",
  "Other comment": "INBOX_OTHER",
  Hidden: "INBOX_HIDDEN",
  "This connection can only read comments. Answer on the network itself.": "CONNECTION_READ_ONLY_COMMENTS",
  "comment(s) to answer": "COMMENT_S_ANSWER",
  "Instant comments are on. Webhook address:": "INSTANT_COMMENTS_ON",
  "Instant comments are off. Set the webhook verify token on the server, then register this webhook address:":
    "INSTANT_COMMENTS_OFF",
  "✓ All good.": "ALL_GOOD_WITH_CHECK",
  "approved Flow result {{value1}}": "APPROVED_FLOW_RESULT_LOWERCASE",
  "Copy from aistudio.google.com/rate-limit (RPD).": "COPY_GEMINI_RPD",
  "Copy from aistudio.google.com/rate-limit (RPM).": "COPY_GEMINI_RPM",
  "Different hashtags looked up in the last 7 days.": "WEEKLY_HASHTAG_USAGE",
  "Different hashtags looked up in the last 7 days (Instagram allows 30)": "WEEKLY_HASHTAG_LIMIT",
  "Copied!": "COPIED_EXCLAMATION",
  Default: "THEME_DEFAULT",
  DONE: "DONE_UPPERCASE",
  EXTRA: "EXTRA_UPPERCASE",
  error: "ERROR_LOWERCASE",
  FAILED: "FAILED_UPPERCASE",
  failed: "FAILED_LOWERCASE",
  "IN PROGRESS": "IN_PROGRESS_UPPERCASE",
  image: "IMAGE_LOWERCASE",
  "in a post": "IN_A_POST_LOWERCASE",
  info: "INFO_LOWERCASE",
  "Loading…": "LOADING_ELLIPSIS",
  none: "NONE_LOWERCASE",
  OFF: "OFF_UPPERCASE",
  ON: "ON_UPPERCASE",
  "Open Google Flow ↗": "OPEN_GOOGLE_FLOW_EXTERNAL",
  "original post": "ORIGINAL_POST_LOWERCASE",
  PAUSED: "PAUSED_UPPERCASE",
  "Post →": "POST_WITH_ARROW",
  post: "POST_LOWERCASE",
  published: "PUBLISHED_LOWERCASE",
  "reach ·": "REACH_WITH_SEPARATOR",
  ready: "READY_LOWERCASE",
  "Remove #{{value1}}": "REMOVE_HASHTAG_VALUE1",
  SCHEDULED: "SCHEDULED_UPPERCASE",
  scheduled: "SCHEDULED_LOWERCASE",
  SKIPPED: "SKIPPED_UPPERCASE",
  "Skipped.": "SKIPPED_WITH_PERIOD",
  "Static script available (": "STATIC_SCRIPT_AVAILABLE_PARENTHESIS",
  "Stopping…": "STOPPING_ELLIPSIS",
  STOPPED: "STOPPED_UPPERCASE",
  video: "VIDEO_LOWERCASE",
  videos: "VIDEOS_LOWERCASE",
  warning: "WARNING_LOWERCASE",
  "· not saved": "NOT_SAVED_WITH_SEPARATOR",
};

const maxNameWords = 4;
const fillerWords = new Set(
  "A AN AND ARE AS AT BE BEEN BY FOR FROM HAD HAS HAVE IN INTO IS IT ITS OF ON OR OUR THAT THE THEIR THERE THESE THEY THIS TO UP WAS WE WILL WITH YOU YOUR".split(
    " ",
  ),
);

function constantName(key) {
  const words = key
    .replaceAll(/\{\{(\w+)\}\}/g, " $1 ")
    .normalize("NFKD")
    .replaceAll(/\p{Mark}/gu, "")
    .match(/[a-z\d]+/gi);
  const tokens = words?.map((word) => word.toUpperCase()) ?? [];
  if (/^\d/.test(tokens[0] ?? "")) tokens.unshift("NUMBER");
  if (tokens.length <= maxNameWords) return tokens.join("_");

  const significant = tokens.filter((word) => !fillerWords.has(word) && !/^VALUE\d+$/.test(word));
  if (/^\d/.test(significant[0] ?? "")) significant.unshift("NUMBER");
  return (significant.length > 0 ? significant : tokens).slice(0, maxNameWords).join("_");
}

function placeholders(message) {
  return [...message.matchAll(/\{\{\s*(\w+)\s*\}\}/g)]
    .map((match) => match[1])
    .sort()
    .join(",");
}

const constants = new Map();
for (const key of Object.keys(english).sort()) {
  if (typeof english[key] !== "string" || !english[key].trim()) {
    throw new Error(`English translation must be a nonempty string for ${JSON.stringify(key)}.`);
  }
  if (!Object.hasOwn(vietnamese, key) || typeof vietnamese[key] !== "string" || !vietnamese[key].trim()) {
    throw new Error(`Missing Vietnamese translation for ${JSON.stringify(key)}.`);
  }
  if (placeholders(english[key]) !== placeholders(vietnamese[key])) {
    throw new Error(`Translation placeholders differ for ${JSON.stringify(key)}.`);
  }
  const name = Object.hasOwn(names, key) ? names[key] : constantName(key);
  if (!/^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/.test(name) || name.split("_").length > maxNameWords) {
    throw new Error(`Set a constant name of at most ${maxNameWords} words for ${JSON.stringify(key)}.`);
  }
  if (constants.has(name)) {
    throw new Error(
      `Constant ${name} matches ${JSON.stringify(constants.get(name))} and ${JSON.stringify(key)}. Add a unique name in generate-i18n-keys.mjs.`,
    );
  }
  constants.set(name, key);
}

for (const key of Object.keys(vietnamese)) {
  if (!Object.hasOwn(english, key)) throw new Error(`Missing English translation for ${JSON.stringify(key)}.`);
}

const declarations = [...constants]
  .sort(([first], [second]) => (first < second ? -1 : first > second ? 1 : 0))
  .map(([name, key]) => `export const ${name}: TranslationKey = ${JSON.stringify(key)};`)
  .join("\n");
const source = [
  "// Generated by npm run i18n:keys. Edit the JSON catalogs and regenerate this file.",
  'import type english from "./en-us.json";',
  "export type TranslationKey = keyof typeof english;",
  declarations,
].join("\n\n");
const config = await resolveConfig(fileURLToPath(outputFile));
const expected = await format(source, { ...config, parser: "typescript" });

if (process.argv.includes("--check")) {
  const actual = await readFile(outputFile, "utf8").catch((error) => {
    if (error.code === "ENOENT") return "";
    throw error;
  });
  if (actual.replaceAll("\r\n", "\n") !== expected) {
    console.error("Translation constants are out of date. Run npm run i18n:keys.");
    process.exitCode = 1;
  }
} else {
  await writeFile(outputFile, expected, "utf8");
}
