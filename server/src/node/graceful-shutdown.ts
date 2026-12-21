import type { Log } from "@/modules/shared/domain/port/logger";

export const SHUTDOWN_TIMEOUT_MS: number = 25_000;

/** The part of the Node HTTP(S) server shutdown needs (`closeIdleConnections` exists on HTTP/1 servers only). */
export type ClosableServer = { close: () => void; closeIdleConnections?: () => void };

export type ShutdownDeps = {
  server: ClosableServer;
  log: Log;
  /** Clears every background timer so no new job starts. */
  stopJobs: () => void;
  /** Work still in flight (scheduled publish, trend fetch, ...) to wait for, at most `timeoutMs`. */
  pending: () => Promise<void>[];
  exit: (code: number) => void;
  timeoutMs?: number;
};

/**
 * Stops the timers, stops accepting connections, waits (bounded) for in-flight jobs, flushes the log, then exits.
 * Resolves after `exit` was called.
 */
export async function shutdown(signal: string, deps: ShutdownDeps): Promise<void> {
  const timeoutMs: number = deps.timeoutMs ?? SHUTDOWN_TIMEOUT_MS;
  deps.log.info(`${signal}: shutting down`);
  deps.stopJobs();
  deps.server.close();
  deps.server.closeIdleConnections?.(); // idle keep-alive sockets would otherwise hold close() open

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut: Promise<boolean> = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(true), timeoutMs);
  });
  const settled: Promise<boolean> = Promise.allSettled(deps.pending()).then(() => false);
  const didTimeOut: boolean = await Promise.race([settled, timedOut]);
  clearTimeout(timer);
  if (didTimeOut) deps.log.warn(`Shutdown: jobs still running after ${timeoutMs / 1000} s, exiting anyway`);

  try {
    await deps.log.flush?.();
  } catch {
    // Nothing more can be logged; exit anyway.
  }
  deps.exit(didTimeOut ? 1 : 0);
}

/** Calls {@link shutdown} on the first SIGTERM / SIGINT; a second signal exits at once. */
export function installShutdownHandlers(deps: ShutdownDeps): void {
  let shuttingDown: boolean = false;
  const onSignal: (signal: NodeJS.Signals) => void = (signal: NodeJS.Signals) => {
    if (shuttingDown) {
      deps.exit(1);
      return;
    }
    shuttingDown = true;
    void shutdown(signal, deps);
  };
  process.on("SIGTERM", onSignal);
  process.on("SIGINT", onSignal);
}
