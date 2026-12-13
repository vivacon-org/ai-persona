export interface MetaPayload {
  id: string;
  post_id?: string;
  video_id?: string;
  access_token?: string;
  permalink?: string;
  permalink_url?: string;
  success?: boolean;
  status_code?: string;
  name?: string;
  username?: string;
  like_count?: number;
  comments_count?: number;
  error?: { message?: string; error_user_msg?: string };
}
