import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { format, resolveConfig } from "prettier";

const catalogDirectory = new URL("../src/shared/i18n/", import.meta.url);
const outputFile = new URL("keys.ts", catalogDirectory);
const english = JSON.parse(await readFile(new URL("en-us.json", catalogDirectory), "utf8"));
const vietnamese = JSON.parse(await readFile(new URL("vi.json", catalogDirectory), "utf8"));

// Give names to symbols and distinguish labels that would generate the same name.
const names = {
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
  "Text on the video: {{value1}}. If Flow misspells it, add it in Instagram instead.": "TEXT_IN_VIDEO",
  "Text on the video": "TEXT_ON_VIDEO",
  "Like the trend": "TEXT_LIKE_TREND",
  "Catchy: like the trend, or a hook written for you": "TEXT_CATCHY",
  "No text": "TEXT_NONE",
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
