export interface TiktokTokenSource {
  canReadVideos(): Promise<boolean>;
  videoAccess(): Promise<string | null>;
}
