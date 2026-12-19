import { X509Certificate } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as acme from "acme-client";
import type { Log } from "../modules/shared/domain/port/logger";
import { parseEnv } from "../modules/shared/infra/config/config";

export type TlsOptions = {
  key: string;
  cert: string;
  domain?: string;
};

const RENEW_WITHIN_MS: number = 14 * 24 * 60 * 60 * 1000;
const DNS_PROPAGATION_MS: number = 25_000;

function normalizeDuckDns(raw: string): { sub: string; fqdn: string } {
  const trimmed: string = raw.trim().toLowerCase();
  const sub: string = trimmed.endsWith(".duckdns.org") ? trimmed.slice(0, -".duckdns.org".length) : trimmed;
  return { sub, fqdn: `${sub}.duckdns.org` };
}

async function callDuckDns(url: string, action: string): Promise<void> {
  const res: Response = await fetch(url);
  const body: string = (await res.text()).trim();
  if (!res.ok || body !== "OK") {
    throw new Error(`DuckDNS ${action} failed (${res.status}): ${body}`);
  }
}

function isCertValid(certPem: string, fqdn: string): boolean {
  try {
    const x509: X509Certificate = new X509Certificate(certPem);
    const expiresAt: number = Date.parse(x509.validTo);
    if (!Number.isFinite(expiresAt) || expiresAt - Date.now() < RENEW_WITHIN_MS) return false;
    return x509.subjectAltName?.includes(`DNS:${fqdn}`) ?? false;
  } catch {
    return false;
  }
}

async function obtainDuckDnsCert(
  dataDir: string,
  sub: string,
  fqdn: string,
  token: string,
  email: string | undefined,
  staging: boolean,
  log: Log,
): Promise<TlsOptions> {
  const tlsDir: string = join(dataDir, "tls");
  mkdirSync(tlsDir, { recursive: true });
  const keyPath: string = join(tlsDir, "privkey.pem");
  const certPath: string = join(tlsDir, "fullchain.pem");
  const accountKeyPath: string = join(tlsDir, "account.key");

  if (existsSync(keyPath) && existsSync(certPath)) {
    const existingCert: string = readFileSync(certPath, "utf8");
    if (isCertValid(existingCert, fqdn)) {
      return { key: readFileSync(keyPath, "utf8"), cert: existingCert, domain: fqdn };
    }
  }

  log.info(`Requesting Let's Encrypt TLS certificate for ${fqdn} via DuckDNS DNS-01...`);
  const accountKey: Buffer = existsSync(accountKeyPath)
    ? readFileSync(accountKeyPath)
    : await acme.crypto.createPrivateKey();
  if (!existsSync(accountKeyPath)) writeFileSync(accountKeyPath, accountKey);

  const client: acme.Client = new acme.Client({
    directoryUrl: staging ? acme.directory.letsencrypt.staging : acme.directory.letsencrypt.production,
    accountKey,
  });

  const [privateKey, csr]: [Buffer, Buffer] = await acme.crypto.createCsr({ commonName: fqdn });
  const cert: string = await client.auto({
    csr,
    ...(email ? { email } : {}),
    termsOfServiceAgreed: true,
    challengePriority: ["dns-01"],
    challengeCreateFn: async (_authz, _challenge, keyAuthorization) => {
      const url: string = `https://www.duckdns.org/update?domains=${encodeURIComponent(sub)}&token=${encodeURIComponent(token)}&txt=${encodeURIComponent(keyAuthorization)}`;
      await callDuckDns(url, "TXT set");
      await new Promise((resolve) => setTimeout(resolve, DNS_PROPAGATION_MS));
    },
    challengeRemoveFn: async () => {
      const url: string = `https://www.duckdns.org/update?domains=${encodeURIComponent(sub)}&token=${encodeURIComponent(token)}&txt=&clear=true`;
      await callDuckDns(url, "TXT clear");
    },
  });

  const keyPem: string = privateKey.toString("utf8");
  writeFileSync(keyPath, keyPem, { mode: 0o600 });
  writeFileSync(certPath, cert, { mode: 0o644 });
  log.info(`TLS certificate saved for ${fqdn}`);
  return { key: keyPem, cert, domain: fqdn };
}

function mergeEnvWithOptionalDotEnv(
  root: string,
  env: Record<string, string | undefined>,
): Record<string, string | undefined> {
  let file: Record<string, string> = {};
  try {
    file = parseEnv(readFileSync(join(root, ".env"), "utf8"));
  } catch {
    // No .env file (expected when secrets are injected via runtime environment variables).
  }
  const merged: Record<string, string | undefined> = { ...file };
  for (const [key, value] of Object.entries(env)) {
    if (value) merged[key] = value;
  }
  return merged;
}

/**
 * Loads TLS credentials when configured via runtime env (or optional .env):
 * - TLS_CERT_PATH + TLS_KEY_PATH for static PEM files, or
 * - DUCKDNS_DOMAIN + DUCKDNS_TOKEN for automatic DuckDNS IP sync + Let's Encrypt DNS-01 certs.
 */
export async function loadTlsConfig(
  root: string,
  dataDir: string,
  log: Log,
  env: Record<string, string | undefined> = process.env,
): Promise<TlsOptions | null> {
  const values: Record<string, string | undefined> = mergeEnvWithOptionalDotEnv(root, env);
  const certPath: string | undefined = values.TLS_CERT_PATH?.trim();
  const keyPath: string | undefined = values.TLS_KEY_PATH?.trim();
  if (certPath && keyPath) {
    return { key: readFileSync(keyPath, "utf8"), cert: readFileSync(certPath, "utf8") };
  }

  const rawDomain: string | undefined = values.DUCKDNS_DOMAIN?.trim();
  const token: string | undefined = values.DUCKDNS_TOKEN?.trim();
  if (!rawDomain || !token) return null;

  const { sub, fqdn }: { sub: string; fqdn: string } = normalizeDuckDns(rawDomain);
  const ipParam: string = values.DUCKDNS_IP?.trim() ?? "";
  await callDuckDns(
    `https://www.duckdns.org/update?domains=${encodeURIComponent(sub)}&token=${encodeURIComponent(token)}&ip=${encodeURIComponent(ipParam)}`,
    "IP update",
  );
  log.info(`DuckDNS A record updated for ${fqdn}`);

  const staging: boolean = values.ACME_STAGING?.trim().toLowerCase() === "true";
  return obtainDuckDnsCert(dataDir, sub, fqdn, token, values.ACME_EMAIL?.trim(), staging, log);
}
