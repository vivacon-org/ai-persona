export const META_GRAPH_URL: string = "https://graph.facebook.com/";
export const META_UPLOAD_URL: string = "https://rupload.facebook.com/video-upload/";

const GOOGLE_API_ORIGIN: string = "https://www.googleapis.com";
export const YOUTUBE_TOKEN_URL: string = "https://oauth2.googleapis.com/token";
export const YOUTUBE_API_URL: string = GOOGLE_API_ORIGIN + "/youtube/v3/";
export const YOUTUBE_REPORTS_URL: string = "https://youtubeanalytics.googleapis.com/v2/reports";
export const YOUTUBE_WATCH_URL: string = "https://www.youtube.com/watch?v=";
export const YOUTUBE_UPLOAD_PATH: string = "/upload/youtube/v3/videos";
export const YOUTUBE_UPLOAD_URL: string = GOOGLE_API_ORIGIN + YOUTUBE_UPLOAD_PATH;
export const YOUTUBE_UPLOAD_ORIGINS: readonly string[] = [GOOGLE_API_ORIGIN, "https://youtube.googleapis.com"];

export const TIKTOK_API_URL: string = "https://open.tiktokapis.com/v2/";
export const TIKTOK_AUTHORIZE_URL: string = "https://www.tiktok.com/v2/auth/authorize/";
export const TIKTOK_TOKEN_URL: string = TIKTOK_API_URL + "oauth/token/";
export const TIKTOK_PROFILE_URL: string = TIKTOK_API_URL + "user/info/?fields=open_id,display_name";
export const TIKTOK_VIDEOS_URL: string = TIKTOK_API_URL + "video/list/";
