export type AcpEnvSetup = {
  env: NodeJS.ProcessEnv;
  extraArgs: string[];
  geminiDir: string | null;
  cleanup: () => void;
};
