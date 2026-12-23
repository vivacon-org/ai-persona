/**
 * Connecting an account happens in a window of its own. Our pages cut the link to windows that show another site
 * (Cross-Origin-Opener-Policy), so when the provider sends that window back to the app, it reports how it went to the
 * page that opened it over a channel only our own pages can use.
 */
const CHANNEL: string = "ai-persona.connection";
const RECEIVED: string = "received";
/** How long the window waits for the page that opened it. */
const ANSWER_MS: number = 1_000;

/** Opens the window. Call it in the click itself: browsers block it any later. null: blocked anyway. */
export function openConnectionWindow(text: string): Window | null {
  const width: number = Math.min(600, screen.availWidth);
  const height: number = Math.min(760, screen.availHeight);
  const left: number = Math.round(window.screenX + (window.outerWidth - width) / 2);
  const top: number = Math.round(window.screenY + (window.outerHeight - height) / 2);
  const opened: Window | null = window.open(
    "",
    "_blank",
    `popup,width=${width},height=${height},left=${left},top=${top}`,
  );
  if (opened) opened.document.body.textContent = text;
  return opened;
}

/** Waits for the window's outcome, once. Returns a function that stops waiting. */
export function awaitConnection(onOutcome: (outcome: string) => void): () => void {
  const channel: BroadcastChannel = new BroadcastChannel(CHANNEL);
  channel.onmessage = ({ data }: MessageEvent<unknown>) => {
    if (typeof data !== "string" || data === RECEIVED) return;
    channel.postMessage(RECEIVED);
    channel.close();
    onOutcome(data);
  };
  return () => channel.close();
}

/** In the window: hands the outcome to the page that waits for it. false: no page does (it was closed, say). */
export function reportConnection(outcome: string): Promise<boolean> {
  return new Promise((resolve) => {
    const channel: BroadcastChannel = new BroadcastChannel(CHANNEL);
    const finish: (received: boolean) => void = (received) => {
      clearTimeout(timer);
      channel.close();
      resolve(received);
    };
    const timer: ReturnType<typeof setTimeout> = setTimeout(() => finish(false), ANSWER_MS);
    channel.onmessage = ({ data }: MessageEvent<unknown>) => {
      if (data === RECEIVED) finish(true);
    };
    channel.postMessage(outcome);
  });
}
