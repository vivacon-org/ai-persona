import { StrictMode, type JSX } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/shared/api";
import { App, ConnectionFinished } from "@/app";
import { applyTheme, readTheme } from "@/app/theme";
import { reportConnection } from "@/shared/utils";
import "@/app/themes/index.scss";
import "@/app/responsive.scss";

applyTheme(readTheme());

function show(page: JSX.Element): void {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>{page}</QueryClientProvider>
    </StrictMode>,
  );
}

// Back from a provider's consent page (server: social-routes.ts). In the sign-in window, the page that opened it takes
// over. With no such page (popups are blocked, or it was closed) this is the app, and Settings says how it went.
const outcome: string | null = new URLSearchParams(location.search).get("connection");
if (outcome)
  void reportConnection(outcome).then((received) => {
    if (received) window.close();
    show(received ? <ConnectionFinished /> : <App />);
  });
else show(<App />);
