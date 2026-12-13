/** One setting the user can change in the app. Values are always one of the choices, or a number inside min..max. */
export interface TuningDef {
  key: string;
  label: string;
  group: "ai" | "trends";
  help: string;
  kind: "model" | "choice" | "number";
  choices?: { value: string; label: string }[];
  min?: number;
  max?: number;
  /** The second model may be "none". */
  optional?: boolean;
}
