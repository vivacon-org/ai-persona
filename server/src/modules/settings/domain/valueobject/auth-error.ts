export const SESSION_COOKIE: "aip_session" = "aip_session";
export const SESSION_DAYS: 30 = 30;

export class AuthError extends Error {
  constructor(
    message: string,
    readonly status: 401 | 403 | 409 | 429 | 400,
  ) {
    super(message);
  }
}
