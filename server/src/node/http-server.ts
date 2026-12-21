import { serve, type ServerType } from "@hono/node-server";
import type { Hono } from "hono";
import { createServer as createHttpsServer } from "node:https";
import type { Log } from "@/modules/shared/domain/port/logger";
import type { TlsOptions } from "./tls";

/** Starts the HTTP (or HTTPS when `tls` is set) listener and returns it so shutdown can close it. */
export function startHttpServer(app: Hono, port: number, host: string, tls: TlsOptions | null, log: Log): ServerType {
  if (tls) {
    return serve(
      {
        fetch: app.fetch,
        port,
        hostname: host,
        createServer: createHttpsServer,
        serverOptions: { key: tls.key, cert: tls.cert },
      },
      () => log.info(`AI Persona web: https://${tls.domain ?? host}:${port}`),
    );
  }
  return serve({ fetch: app.fetch, port, hostname: host }, () =>
    log.info(`AI Persona web: http://${host === "0.0.0.0" ? "localhost" : host}:${port}`),
  );
}
