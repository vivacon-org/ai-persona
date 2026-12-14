export interface WatermarkVersionUpdateInfo {
  scriptId: string;
  scriptName: string;
  scriptFile: string;
  ready: boolean;
  saved: boolean;
  version?: number;
  reason?: string;
}
