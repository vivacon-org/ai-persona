import { I18N_KEYS, tr } from "@/shared/i18n";
import { useCallback, useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { api } from "@/shared/api";
import type { TabProps } from "@/shared/types";
import type { AntigravityAccountStatus, AntigravityAuthMode, AntigravityModel } from "@/features/watermark/types";
import { errorMessage } from "@/shared/utils";

function defaultAntigravityModel(models: AntigravityModel[]): AntigravityModel | undefined {
  return (
    models.find((model) => /\bneon\b/i.test(`${model.name} ${model.id.replace(/[_-]/g, " ")}`)) ??
    models.find((model) => model.default) ??
    models[0]
  );
}

/** The Antigravity account, model choice and sign-in actions for the watermark tab. */
export type AntigravityState = {
  account: AntigravityAccountStatus | null;
  models: AntigravityModel[];
  modelId: string;
  setModelId: Dispatch<SetStateAction<string>>;
  effort: string;
  setEffort: Dispatch<SetStateAction<string>>;
  efforts: string[];
  authBusy: boolean;
  modeBusy: boolean;
  loadAccount: (refresh?: boolean) => Promise<void>;
  handleModeChange: (mode: AntigravityAuthMode) => Promise<void>;
  handleAuth: () => Promise<void>;
  handleSubmitCode: (code: string) => Promise<void>;
  handleCancelAuth: () => Promise<void>;
};

export function useAntigravity(active: boolean, running: boolean, notify: TabProps["notify"]): AntigravityState {
  const [account, setAccount] = useState<AntigravityAccountStatus | null>(null);
  const [modelId, setModelId] = useState("");
  const [effort, setEffort] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [modeBusy, setModeBusy] = useState(false);

  const loadAccount: (refresh?: boolean) => Promise<void> = useCallback(
    async (refresh = false) => {
      try {
        const nextAccount: AntigravityAccountStatus = await api<AntigravityAccountStatus>(
          "/api/watermark/account" + (refresh ? "?refresh=1" : ""),
        );
        setAccount(nextAccount);
      } catch (error) {
        if (refresh) notify(errorMessage(error), "error");
      }
    },
    [notify],
  );

  useEffect(() => {
    if (!active) return;
    void loadAccount();
    const timer: number = window.setInterval(() => void loadAccount(), 3000);
    return () => clearInterval(timer);
  }, [active, loadAccount]);

  const models: AntigravityModel[] = account?.models ?? [];
  useEffect(() => {
    if (!models.length) return;
    setModelId((current) =>
      models.some((model) => model.id === current) ? current : (defaultAntigravityModel(models)?.id ?? ""),
    );
  }, [models]);

  const selectedModel: AntigravityModel | undefined = useMemo(
    () => models.find((model) => model.id === modelId) ?? defaultAntigravityModel(models),
    [models, modelId],
  );
  const efforts: string[] = selectedModel?.efforts ?? [];

  useEffect(() => {
    if (!efforts.length) {
      setEffort("");
      return;
    }
    setEffort((current) => {
      if (efforts.includes(current)) return current;
      if (selectedModel?.defaultEffort && efforts.includes(selectedModel.defaultEffort))
        return selectedModel.defaultEffort;
      return efforts.includes("medium") ? "medium" : (efforts[0] ?? "");
    });
  }, [selectedModel?.id, efforts.join(",")]);

  const handleModeChange: (mode: AntigravityAuthMode) => Promise<void> = async (mode: AntigravityAuthMode) => {
    if (running || modeBusy || authBusy) return;
    setModeBusy(true);
    try {
      const next: AntigravityAccountStatus = await api<AntigravityAccountStatus>("/api/watermark/mode", {
        json: { mode },
      });
      setAccount(next);
      notify(
        mode === "oauth" ? tr(I18N_KEYS.SWITCHED_ANTIGRAVITY_TO_OAUTH) : tr(I18N_KEYS.SWITCHED_ANTIGRAVITY_API_KEY),
      );
    } catch (error) {
      notify(errorMessage(error), "error");
    } finally {
      setModeBusy(false);
    }
  };

  const handleAuth: () => Promise<void> = async () => {
    if (!account || running || authBusy || modeBusy) return;
    setAuthBusy(true);
    try {
      const next: AntigravityAccountStatus = await api<AntigravityAccountStatus>("/api/watermark/auth", {
        json: { action: account.authenticated ? "sign-out" : "authenticate" },
      });
      setAccount(next);
      if (account.authenticated) notify(tr(I18N_KEYS.SIGNED_OUT_OF_ANTIGRAVITY));
    } catch (error) {
      notify(errorMessage(error), "error");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSubmitCode: (code: string) => Promise<void> = async (code: string) => {
    if (running || authBusy || modeBusy) return;
    setAuthBusy(true);
    try {
      const next: AntigravityAccountStatus = await api<AntigravityAccountStatus>("/api/watermark/auth", {
        json: { action: "submit-code", code },
      });
      setAccount(next);
      if (next.available) notify(tr(I18N_KEYS.SIGNED_IN_TO_ANTIGRAVITY));
      else if (next.authError) notify(next.authError, "error");
    } catch (error) {
      notify(errorMessage(error), "error");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleCancelAuth: () => Promise<void> = async () => {
    if (authBusy) return;
    setAuthBusy(true);
    try {
      const next: AntigravityAccountStatus = await api<AntigravityAccountStatus>("/api/watermark/auth", {
        json: { action: "cancel" },
      });
      setAccount(next);
    } catch (error) {
      notify(errorMessage(error), "error");
    } finally {
      setAuthBusy(false);
    }
  };

  return {
    account,
    models,
    modelId,
    setModelId,
    effort,
    setEffort,
    efforts,
    authBusy,
    modeBusy,
    loadAccount,
    handleModeChange,
    handleAuth,
    handleSubmitCode,
    handleCancelAuth,
  };
}
