/** Shown once, to add the account to an authenticator app. uri is the text of the QR code. */
export type TwoFactorSetup = { secret: string; uri: string };
