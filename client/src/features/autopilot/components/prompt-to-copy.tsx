import classes from "@/features/autopilot/styles/classes";
import { copyAndOpenFlow } from "@/features/studio";
import { Button } from "@/shared/components";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { TabProps } from "@/shared/types";
import type { JSX } from "react";

/** The prompt of one picture or clip, to use in another app. */
export function PromptToCopy({ prompt, notify }: { prompt: string } & Pick<TabProps, "notify">): JSX.Element {
  const openFlow = async (): Promise<void> => {
    const copied: boolean = await copyAndOpenFlow(prompt);
    notify(tr(copied ? I18N_KEYS.PROMPT_COPIED_ADD_HERE : I18N_KEYS.OPENED_GOOGLE_FLOW_COPY));
  };
  return (
    <>
      <div className={classes.row}>
        <Button variant="primary" onClick={() => void openFlow()}>
          {tr(I18N_KEYS.COPY_PROMPT_OPEN_FLOW)}
        </Button>
      </div>
      <details>
        <summary>{tr(I18N_KEYS.SHOW_PROMPT)}</summary>
        <pre className={classes.promptText}>{prompt}</pre>
      </details>
    </>
  );
}
