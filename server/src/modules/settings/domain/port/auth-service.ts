export interface AuthService {
  email(): Promise<string | null>;
  needsSetup(): Promise<boolean>;
  setAccount(email: string, password: string): Promise<void>;
  login(email: string, password: string): Promise<string>;
  check(cookie: string | undefined): Promise<boolean>;
}
