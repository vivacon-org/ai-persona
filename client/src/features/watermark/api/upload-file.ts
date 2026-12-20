import { I18N_KEYS, tr } from "@/shared/i18n";
import type { WatermarkItemView } from "@/features/watermark/types";

export function uploadOneFile(endpoint: string, file: File, onPct: (pct: number) => void): Promise<WatermarkItemView> {
  return new Promise((resolve, reject) => {
    const xhr: XMLHttpRequest = new XMLHttpRequest();
    xhr.open("POST", `${endpoint}/upload`);
    xhr.setRequestHeader("X-File-Name", encodeURIComponent(file.name));
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onPct(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onload = () => {
      let body: WatermarkItemView | { error?: string } = {};
      try {
        body = JSON.parse(xhr.responseText);
      } catch {}
      if (xhr.status >= 200 && xhr.status < 300) resolve(body as WatermarkItemView);
      else reject(new Error(body.error ?? tr(I18N_KEYS.UPLOAD_FAILED_HTTP_VALUE1, { value1: xhr.status })));
    };
    xhr.onerror = () => reject(new Error(tr(I18N_KEYS.UPLOAD_FAILED_PLEASE_TRY)));
    xhr.send(file);
  });
}
