import { useState } from "react";
import { api, type AuthStatus } from "@/shared/api/api";

/** Log in to the one account. There is no sign-up: the account is made on the server (npm run account). */
export function Login({ auth, onDone }: { auth: AuthStatus; onDone: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await api("/api/auth/login", { json: { email, password } });
      onDone();
    } catch (caught) {
      setError((caught as Error).message);
      setPassword("");
    } finally {
      setBusy(false);
    }
  };
  if (auth.needsSetup)
    return (
      <div className="login-page">
        <div className="login-card">
          <div className="logo big" aria-hidden="true">C</div>
          <h1>No account yet</h1>
          <p className="muted">The account is created on the server, not here. In <code>~/ai-persona/web</code> run <code>npm run account</code>, then reload this page.</p>
        </div>
      </div>
    );
  return (
    <div className="login-page">
      <form className="login-card" onSubmit={submit}>
        <div className="logo big" aria-hidden="true">C</div>
        <h1>Welcome back</h1>
        <p className="muted">Log in to AI Persona</p>
        <label>Email<input type="email" autoFocus autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label>Password<input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        {error && <p className="error-text" role="alert">{error}</p>}
        <button className="primary" disabled={busy || !password || !email}>{busy ? "…" : "Log in"}</button>
        <p className="small muted">Forgot the password? Run <code>npm run account</code> on the server.</p>
      </form>
    </div>
  );
}
