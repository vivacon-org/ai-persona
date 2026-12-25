import { copy } from "@/shared/utils";
import { FLOW_URL } from "./flow-url";

/** Opens Google Flow with the prompt ready to paste. False: the browser did not allow copying it. */
export async function copyAndOpenFlow(prompt: string): Promise<boolean> {
  const copied: boolean = await copy(prompt).then(
    () => true,
    () => false,
  );
  window.open(FLOW_URL, "_blank", "noopener,noreferrer");
  return copied;
}
