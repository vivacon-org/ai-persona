import { useState } from "react";
import { locale } from "@/shared/i18n";
import { compact } from "@/shared/utils";
import styles from "@/features/analytics/styles/analytics.module.scss";
import type { MetricReading } from "@/features/analytics/types";

type DayPoint = { day: number; value: number | null };
const dayMs: number = 86_400_000;

/** Represent local calendar dates on a UTC scale so daylight saving never changes day spacing. */
function calendarDay(at: number): number {
  const date: Date = new Date(at);
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}

export function dailyPoints(
  readings: MetricReading[],
  publishedAt: number | null,
  now: number,
  daily = false,
): DayPoint[] {
  // YouTube reports use Pacific calendar dates. Their ISO day labels are encoded as UTC midnight.
  const dayOf: (at: number) => number = daily ? pacificDay : calendarDay;
  const latest: Map<number, MetricReading> = new Map();
  const last: number = dayOf(now);
  let firstReading: number = last;
  for (const reading of readings) {
    const day: number = daily ? reading.at : calendarDay(reading.at);
    if ((latest.get(day)?.at ?? -Infinity) <= reading.at) latest.set(day, reading);
    firstReading = Math.min(firstReading, day);
  }
  const first: number = Math.min(last, publishedAt === null ? firstReading : dayOf(publishedAt));
  return Array.from({ length: (last - first) / dayMs + 1 }, (_, index) => {
    const day: number = first + index * dayMs;
    return { day, value: latest.get(day)?.value ?? null };
  });
}

const pacific: Intl.DateTimeFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Los_Angeles",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
function pacificDay(at: number): number {
  return Date.parse(pacific.format(at));
}

const CHART_W: number = 360;
const CHART_H: number = 156;
const PAD: { top: number; right: number; bottom: number; left: number } = {
  top: 12,
  right: 12,
  bottom: 24,
  left: 40,
};

/** Lightweight, zero-dependency inline SVG line chart for daily post metrics. */
export default function PostChart({
  readings,
  daily,
  publishedAt,
  label,
}: {
  daily: boolean;
  readings: MetricReading[];
  publishedAt: number | null;
  label: string;
}) {
  const [hovered, setHovered]: [number | null, (index: number | null) => void] = useState<number | null>(null);
  const points: DayPoint[] = dailyPoints(readings, publishedAt, Date.now(), daily);
  const language: string = locale();
  const showYear: boolean = points.length > 365;
  const shortDate: Intl.DateTimeFormat = new Intl.DateTimeFormat(language, {
    ...(showYear ? { year: "numeric" as const } : {}),
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  const longDate: Intl.DateTimeFormat = new Intl.DateTimeFormat(language, {
    dateStyle: "medium",
    timeZone: "UTC",
  });

  const numericValues: number[] = points.map((p) => p.value).filter((v): v is number => v !== null);
  const maxVal: number = Math.max(1, ...numericValues);
  const plotW: number = CHART_W - PAD.left - PAD.right;
  const plotH: number = CHART_H - PAD.top - PAD.bottom;

  const xOf: (index: number) => number = (index) =>
    points.length <= 1 ? PAD.left + plotW / 2 : PAD.left + (index / (points.length - 1)) * plotW;
  const yOf: (value: number) => number = (value) => PAD.top + plotH - (value / maxVal) * plotH;

  // Build connected polyline segments across consecutive non-null points.
  const segments: string[] = [];
  let current: string[] = [];
  points.forEach((point, index) => {
    if (point.value === null) {
      if (current.length) {
        segments.push(current.join(" "));
        current = [];
      }
      return;
    }
    current.push(`${current.length ? "L" : "M"}${xOf(index).toFixed(1)},${yOf(point.value).toFixed(1)}`);
  });
  if (current.length) segments.push(current.join(" "));

  const yTicks: number[] = [0, Math.round(maxVal / 2), maxVal].filter((v, i, arr) => arr.indexOf(v) === i);
  const firstDay: number | undefined = points[0]?.day;
  const lastDay: number | undefined = points.at(-1)?.day;
  const activePoint: DayPoint | undefined = hovered === null ? undefined : points[hovered];

  return (
    <figure className={styles.chart} aria-label={label}>
      <svg
        viewBox={`0 0 ${CHART_W} ${CHART_H}`}
        width="100%"
        height={180}
        role="img"
        aria-label={label}
        style={{ display: "block", overflow: "visible" }}
        onMouseLeave={() => setHovered(null)}
      >
        {yTicks.map((tick) => {
          const y: number = yOf(tick);
          return (
            <g key={tick}>
              <line x1={PAD.left} x2={CHART_W - PAD.right} y1={y} y2={y} stroke="var(--line)" strokeWidth={1} />
              <text
                x={PAD.left - 6}
                y={y + 4}
                textAnchor="end"
                fill="var(--muted)"
                fontSize={11}
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {compact(tick)}
              </text>
            </g>
          );
        })}
        {firstDay !== undefined && (
          <text x={PAD.left} y={CHART_H - 4} textAnchor="start" fill="var(--muted)" fontSize={11}>
            {shortDate.format(firstDay)}
          </text>
        )}
        {lastDay !== undefined && points.length > 1 && (
          <text x={CHART_W - PAD.right} y={CHART_H - 4} textAnchor="end" fill="var(--muted)" fontSize={11}>
            {shortDate.format(lastDay)}
          </text>
        )}
        {segments.map((d, idx) => (
          <path
            key={idx}
            className="post-chart-line"
            d={d}
            fill="none"
            stroke="var(--metric-color, var(--accent))"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
        {points.map((point, index) => {
          if (point.value === null) return null;
          const cx: number = xOf(index);
          const cy: number = yOf(point.value);
          return (
            <g key={point.day} onMouseEnter={() => setHovered(index)}>
              <circle cx={cx} cy={cy} r={hovered === index ? 4.5 : 3} fill="var(--metric-color, var(--accent))">
                <title>
                  {longDate.format(point.day)}: {point.value.toLocaleString(language)}
                </title>
              </circle>
              <circle cx={cx} cy={cy} r={10} fill="var(--color-transparent)" />
            </g>
          );
        })}
      </svg>
      {activePoint && activePoint.value !== null && (
        <figcaption style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>
          {longDate.format(activePoint.day)} · <b>{activePoint.value.toLocaleString(language)}</b>
        </figcaption>
      )}
    </figure>
  );
}
