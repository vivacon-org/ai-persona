export interface WatermarkOverrideScriptInfo {
  scriptId: string;
  scriptName: string;
  scriptFile: string;
  ready: boolean;
  overridden: boolean;
  version?: number;
  reason?: string;
}
