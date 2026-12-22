/**
 * The persona made from the single-user app (migration 0024) or by `npm run account`. It is the self-hosting operator:
 * only this persona may use operator-level local tools (the reference image folder, the watermark tab, the TikTok
 * refresh token and the Workers AI binding from the server's own configuration).
 */
export const LEGACY_PERSONA_ID = "owner";
export const LEGACY_USER_ID = "u_owner";
