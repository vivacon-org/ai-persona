import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../../src/client/api";
import type { TabProps } from "../../src/client/App";
import type { AntigravityAccountStatus, AntigravityAuthMode, AntigravityModel } from "../domain/types";

function defaultAntigravityModel(models: AntigravityModel[]): AntigravityModel | undefined {
  return (
    models.find((m) => /\bneon\b/i.test(`${m.name} ${m.id.replace(/[_-]/g, " ")}`)) ??
    models.find((m) => m.default) ??
    models[0]
  );
}

export function useAntigravity(active: boolean, running: boolean, notify: TabProps["notify"]) {
  const [account, setAccount] = useState<AntigravityAccountStatus | null>(null);
  const [modelId, setModelId] = useState("");
  const [effort, setEffort] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [modeBusy, setModeBusy] = useState(false);

  const loadAccount = useCallback(async (refresh = false) => {
    try {
      const a = await api<AntigravityAccountStatus>("/api/watermark/account" + (refresh ? "?refresh=1" : ""));
      setAccount(a);
    } catch (e) {
      if (refresh) notify((e as Error).message, "error");
    }
  }, [notify]);

  useEffect(() => {
    if (!active) return;
    void loadAccount();
    const timer = setInterval(() => void loadAccount(), 3000);
    return () => clearInterval(timer);
  }, [active, loadAccount]);

  const models = account?.models ?? [];
  useEffect(() => {
    if (!models.length) return;
    setModelId((cur) => (models.some((m) => m.id === cur) ? cur : (defaultAntigravityModel(models)?.id ?? "")));
  }, [models]);

  const selectedModel = useMemo(
    () => models.find((m) => m.id === modelId) ?? defaultAntigravityModel(models),
    [models, modelId],
  );
  const efforts = selectedModel?.efforts ?? [];

  useEffect(() => {
    if (!efforts.length) {
      setEffort("");
      return;
    }
    setEffort((cur) => {
      if (efforts.includes(cur)) return cur;
      if (selectedModel?.defaultEffort && efforts.includes(selectedModel.defaultEffort)) return selectedModel.defaultEffort;
      return efforts.includes("medium") ? "medium" : efforts[0];
    });
  }, [selectedModel?.id, efforts.join(",")]);

  const handleModeChange = async (mode: AntigravityAuthMode) => {
    if (running || modeBusy || authBusy) return;
    setModeBusy(true);
    try {
      const next = await api<AntigravityAccountStatus>("/api/watermark/mode", { json: { mode } });
      setAccount(next);
      notify(mode === "oauth" ? "Switched Antigravity to OAuth" : "Switched Antigravity to API key (.env)");
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setModeBusy(false);
    }
  };

  const handleAuth = async () => {
    if (!account || running || authBusy || modeBusy) return;
    setAuthBusy(true);
    try {
      const next = await api<AntigravityAccountStatus>("/api/watermark/auth", {
        json: { action: account.authenticated ? "sign-out" : "authenticate" },
      });
      setAccount(next);
      if (account.authenticated) notify("Signed out of Antigravity");
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSubmitCode = async (code: string) => {
    if (running || authBusy || modeBusy) return;
    setAuthBusy(true);
    try {
      const next = await api<AntigravityAccountStatus>("/api/watermark/auth", {
        json: { action: "submit-code", code },
      });
      setAccount(next);
      if (next.available) notify("Signed in to Antigravity");
      else if (next.authError) notify(next.authError, "error");
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleCancelAuth = async () => {
    if (authBusy) return;
    setAuthBusy(true);
    try {
      const next = await api<AntigravityAccountStatus>("/api/watermark/auth", { json: { action: "cancel" } });
      setAccount(next);
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setAuthBusy(false);
    }
  };

  return {
    account, models, modelId, setModelId, effort, setEffort, efforts, authBusy, modeBusy,
    loadAccount, handleModeChange, handleAuth, handleSubmitCode, handleCancelAuth,
  };
}
