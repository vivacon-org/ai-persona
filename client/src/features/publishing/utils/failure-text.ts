import type { Publication } from "@/features/publishing/types";
import { translateExternalText } from "@/shared/i18n";
import type { Status } from "@/shared/types";
import { networkName } from "@/shared/utils";

/** What went wrong on each network of a failed post, in one line. */
export function failureText(publication: Publication, status: Status | null): string {
  return publication.results
    .filter((result) => !result.ok)
    .map((result) => `${networkName(status, result.platform)}: ${translateExternalText(result.error ?? "")}`)
    .join("; ");
}
