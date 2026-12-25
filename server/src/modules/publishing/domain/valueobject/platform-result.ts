import type { Platform } from "./platform";

export type PlatformResult = {
  platform: Platform;
  ok: boolean;
  id?: string;
  permalink?: string;
  error?: string;
  /** With ok false: no clear answer came back, so the post may be online. The user says whether it is before it can be sent again. */
  unconfirmed?: true;
};
