export interface AuthService {
  email(): Promise<string | null>;
  needsSetup(): Promise<boolean>;
  setAccount(email: string, password: string): Promise<void>;
  login(email: string, password: string): Promise<string>;
  check(cookie: string | undefined): Promise<boolean>;
  /** Revokes every session when cookie is a valid session; does nothing otherwise. */
  logout(cookie: string | undefined): Promise<void>;
}
