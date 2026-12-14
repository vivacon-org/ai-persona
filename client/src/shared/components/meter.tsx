export function Meter({
  label,
  used,
  max,
  unit = "",
  onClick,
}: {
  label: string;
  used: number;
  max: number;
  unit?: string;
  onClick?: () => void;
}) {
  const percent: number = Math.min(100, (used / max) * 100);
  const level: "" | "warn" | "bad" = percent >= 90 ? "bad" : percent >= 75 ? "warn" : "";
  return (
    <div className={"meter " + level} onClick={onClick} role={onClick ? "button" : undefined}>
      <div className="row small">
        <span className="grow">{label}</span>
        <span>
          {used}
          {unit} / {max}
          {unit}
        </span>
      </div>
      <div className="bar-track" role="progressbar" aria-valuenow={used} aria-valuemax={max} aria-label={label}>
        <div className="bar-fill" style={{ width: percent + "%" }} />
      </div>
    </div>
  );
}
