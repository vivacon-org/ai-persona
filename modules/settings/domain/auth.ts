export const SESSION_COOKIE = "aip_session";
export const SESSION_DAYS = 30;

export class AuthError extends Error {
  constructor(message: string, readonly status: 401 | 403 | 409 | 429 | 400) {
    super(message);
  }
}

export interface AuthService {
  needsSetup(): Promise<boolean>;
  setAccount(email: string, password: string): Promise<void>;
  login(email: string, password: string): Promise<string>;
  check(cookie: string | undefined): Promise<boolean>;
}
