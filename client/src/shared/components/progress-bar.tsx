export function ProgressBar({
  label,
  value,
  max = 100,
  indeterminatePercent = 0,
  fillClassName,
}: {
  label: string;
  value: number | null;
  max?: number;
  indeterminatePercent?: number;
  fillClassName?: string;
}) {
  const limit: number = Number.isFinite(max) && max > 0 ? max : 100;
  const current: number | undefined =
    value === null || !Number.isFinite(value) ? undefined : Math.max(0, Math.min(value, limit));
  const percent: number =
    current === undefined ? Math.max(0, Math.min(100, indeterminatePercent)) : (current / limit) * 100;
  return (
    <div role="progressbar" className="bar-track" aria-label={label} aria-valuenow={current} aria-valuemax={limit}>
      <div className={fillClassName ? `bar-fill ${fillClassName}` : "bar-fill"} style={{ width: `${percent}%` }} />
    </div>
  );
}
