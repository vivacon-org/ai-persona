import type { TuningDef } from "@/modules/settings/domain/valueobject/tuning-def";

/** One setting as the Setup tab shows it: its definition, the choices offered now, its current and default value. */
export type TuningEntry = Omit<TuningDef, "choices"> & {
  choices: { value: string | undefined; label: string | undefined }[] | undefined;
  value: string | undefined;
  default: string | undefined;
};
