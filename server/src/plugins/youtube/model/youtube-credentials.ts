/** What a customer pasted: an access token, or their own Google app with a refresh token. */
export type YoutubeCredentials = { token: string; clientId?: string; clientSecret?: string; refreshToken?: string };
