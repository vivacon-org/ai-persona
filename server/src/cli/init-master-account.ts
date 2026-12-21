import { createInterface, type Interface as ReadlineInterface } from "node:readline";
import { loadConfig } from "@/modules/shared/infra/config/config-node";
import { PASSWORD_ROUNDS } from "@/modules/shared/infra/config/secrets";
import { loadMigrations } from "@/modules/shared/infra/persistence/sqlite-provider";
import { Auth, type AuthService } from "@/modules/settings";
import { makeContainer } from "@/app/container";
import { schemaReady, targetFromArgs, WranglerSettings, type D1Target } from "./wrangler";
import { errorMessage } from "@/modules/shared/domain/util/error-message";

// npm run account: creates the one login account, or replaces it (new email and/or password).
//   npm run account -- --remote   the same for the app on Cloudflare (--local: wrangler dev on this Mac)
// Typed in the terminal, so the password is not in the shell history. Other browsers are logged out.
function ask(question: string, hidden = false): Promise<string> {
  const readlineInterface: ReadlineInterface = createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: true,
  });
  if (hidden)
    (readlineInterface as typeof readlineInterface & { _writeToOutput: (text: string) => void })._writeToOutput = (
      text,
    ) => {
      if (text.includes(question)) process.stdout.write(question);
    };
  return new Promise((resolve) =>
    readlineInterface.question(question, (answer) => {
      readlineInterface.close();
      if (hidden) process.stdout.write("\n");
      resolve(answer.trim());
    }),
  );
}

const target: D1Target | null = targetFromArgs();
let auth: AuthService;
if (target) {
  if (!schemaReady(target, loadMigrations().length)) {
    console.log(
      `The Cloudflare database is missing tables. Run: npx wrangler d1 migrations apply ai-persona --${target}`,
    );
    process.exit(1);
  }
  // Hashed here with Cloudflare's rounds and pepper: APP_SECRET in .env must be the one given to Cloudflare (npm run cf:secrets).
  auth = new Auth(new WranglerSettings(target), loadConfig().appSecret, Date.now, PASSWORD_ROUNDS.cloudflare);
  console.log(
    target === "remote" ? "Account of the app on Cloudflare." : "Account of the local Cloudflare test (wrangler dev).",
  );
} else auth = (await makeContainer()).authService;
const current: string | null = await auth.email();
console.log(current ? `Current account: ${current}` : "No account yet.");
const email: string = (await ask(`Email${current ? ` (Enter keeps ${current})` : ""}: `)) || current || "";
const password: string = await ask("New password (8+ characters): ", true);
if (password !== (await ask("Same password again: ", true))) {
  console.log("The two passwords are not the same. Nothing changed.");
  process.exit(1);
}
try {
  await auth.setAccount(email, password);
  console.log(`Saved. Log in as ${email.toLowerCase()}.`);
  process.exit(0);
} catch (error) {
  console.log(`${errorMessage(error)}. Nothing changed.`);
  process.exit(1);
}
