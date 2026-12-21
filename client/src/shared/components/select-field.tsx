import { useId, type JSX } from "react";
import { NativeSelect, type NativeSelectProps } from "./native-select";

export function SelectField<Value extends string | number>({
  id,
  label,
  fieldClassName,
  ...selectProps
}: NativeSelectProps<Value> & { label: string; fieldClassName?: string }): JSX.Element {
  const generatedId: string = useId();
  const fieldId: string = id ?? generatedId;
  return (
    <div className={fieldClassName}>
      <label htmlFor={fieldId}>{label}</label>
      <NativeSelect {...selectProps} id={fieldId} />
    </div>
  );
}
