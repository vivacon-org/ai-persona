import type { LoginResult } from "./login-result";

/** A right password: logged in, or asked for the second factor first (challenge names this login attempt). */
export type LoginOutcome = { session: LoginResult; challenge: null } | { session: null; challenge: string };
