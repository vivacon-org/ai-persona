import type { ComponentPropsWithoutRef, JSX } from "react";

export type NativeSelectOption<Value extends string | number> = {
  value: Value;
  label: string;
  disabled?: boolean;
};

export type NativeSelectProps<Value extends string | number> = Omit<
  ComponentPropsWithoutRef<"select">,
  "children" | "defaultValue" | "multiple" | "onChange" | "value"
> & {
  options: readonly NativeSelectOption<Value>[];
  value: Value;
  onChange: (value: Value) => void;
};

export function NativeSelect<Value extends string | number>({
  options,
  onChange,
  ...props
}: NativeSelectProps<Value>): JSX.Element {
  return (
    <select
      {...props}
      onChange={(event) => {
        const option: NativeSelectOption<Value> | undefined = options.find(
          ({ value }) => String(value) === event.currentTarget.value,
        );
        if (option && !option.disabled) onChange(option.value);
      }}
    >
      {options.map(({ value, label, disabled }) => (
        <option key={value} value={value} disabled={disabled}>
          {label}
        </option>
      ))}
    </select>
  );
}
