export type TwoFactorStatus = { enabled: boolean; recoveryCodesLeft: number };

/** Shown once: the secret for the authenticator app, also as the text of the QR code. */
export type TwoFactorSetup = { secret: string; uri: string };
