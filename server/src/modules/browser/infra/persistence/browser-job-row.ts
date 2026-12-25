import type { BrowserJob } from "@/modules/browser/domain/entity/browser-job";
import type { BrowserJobStatus } from "@/modules/browser/domain/valueobject/browser-job-status";
import type { BrowserPicture } from "@/modules/browser/domain/valueobject/browser-picture";
import { asJsonObject } from "@/modules/shared/domain/util/json-object";
import type { SqlRow, SqlValue } from "@/modules/shared/infra/persistence/model/database";
import { textOrNull } from "@/modules/shared/infra/persistence/sql-helpers";

const STATUSES: readonly BrowserJobStatus[] = ["queued", "running", "done", "taken", "failed", "cancelled"];

function picturesOf(value: SqlValue | undefined): BrowserPicture[] {
  const list: unknown = JSON.parse(String(value));
  if (!Array.isArray(list)) return [];
  return list.map(asJsonObject).map(({ file, name, mimeType }) => ({
    file: String(file),
    name: String(name),
    mimeType: String(mimeType),
  }));
}

const side = (value: SqlValue | undefined): number | null => (typeof value === "number" ? value : null);

export function jobOf(row: SqlRow): BrowserJob {
  const file: string | null = textOrNull(row.output_file);
  return {
    id: String(row.id),
    requestKey: String(row.request_key),
    kind: row.kind === "video" ? "video" : "image",
    prompt: String(row.prompt),
    tall: Number(row.tall) === 1,
    pictures: picturesOf(row.pictures),
    status: STATUSES.find((status) => status === row.status) ?? "failed",
    error: textOrNull(row.error),
    output:
      file === null
        ? null
        : { file, mimeType: String(row.output_type), width: side(row.width), height: side(row.height) },
    createdAt: Number(row.created_at),
  };
}
