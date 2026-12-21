import { useState, type JSX } from "react";
import { I18N_KEYS, locale, tr } from "@/shared/i18n";
import { compact } from "@/shared/utils";
import styles from "@/features/analytics/styles/analytics.module.scss";
import type { DayPoint } from "./daily-points";

const CHART_W: number = 360;
const CHART_H: number = 156;
const PAD: { top: number; right: number; bottom: number; left: number } = {
  top: 12,
  right: 12,
  bottom: 24,
  left: 40,
};

/** Lightweight, zero-dependency inline SVG line chart for daily post metrics. */
export default function PostChart({ points, label }: { points: DayPoint[]; label: string }): JSX.Element {
  const [hovered, setHovered]: [number | null, (index: number | null) => void] = useState<number | null>(null);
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

  const line: string[] = [];
  points.forEach((point, index) => {
    if (point.value === null) return;
    line.push(`${line.length ? "L" : "M"}${xOf(index).toFixed(1)},${yOf(point.value).toFixed(1)}`);
  });

  const yTicks: number[] = [0, Math.round(maxVal / 2), maxVal].filter((v, i, arr) => arr.indexOf(v) === i);
  const firstDay: number | undefined = points[0]?.day;
  const lastDay: number | undefined = points.at(-1)?.day;
  const activePoint: DayPoint | undefined = hovered === null ? undefined : points[hovered];
  const firstSample: number = points.findIndex((point) => point.value !== null);
  const tickStep: number = Math.max(1, Math.ceil((points.length - 1) / 30));
  const middle: number = Math.floor((points.length - 1) / 2);

  return (
    <figure className={styles.chart} aria-label={label}>
      <svg
        viewBox={`0 0 ${CHART_W} ${CHART_H}`}
        width="100%"
        height={180}
        role="img"
        aria-label={label}
        style={{ display: "block", overflow: "visible" }}
      >
        {firstSample > 0 && (
          <rect
            x={PAD.left}
            y={PAD.top}
            width={xOf(firstSample) - PAD.left}
            height={plotH}
            fill="var(--muted)"
            opacity={0.09}
          />
        )}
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
        <g fill="var(--muted)" fontSize={11}>
          <line
            x1={PAD.left}
            x2={CHART_W - PAD.right}
            y1={PAD.top + plotH}
            y2={PAD.top + plotH}
            stroke="currentColor"
            strokeOpacity={0.35}
          />
          {points.map(({ day }, index) =>
            index % tickStep === 0 || index === points.length - 1 ? (
              <line
                key={day}
                x1={xOf(index)}
                x2={xOf(index)}
                y1={PAD.top + plotH}
                y2={PAD.top + plotH + 5}
                stroke="var(--muted)"
              />
            ) : null,
          )}
          {points.length >= 3 && points[middle] && (
            <text x={xOf(middle)} y={CHART_H - 4} textAnchor="middle">
              {shortDate.format(points[middle].day)}
            </text>
          )}
        </g>
        {firstDay !== undefined && (
          <text
            x={xOf(0)}
            y={CHART_H - 4}
            textAnchor={points.length === 1 ? "middle" : "start"}
            fill="var(--muted)"
            fontSize={11}
          >
            {shortDate.format(firstDay)}
          </text>
        )}
        {lastDay !== undefined && points.length > 1 && (
          <text x={CHART_W - PAD.right} y={CHART_H - 4} textAnchor="end" fill="var(--muted)" fontSize={11}>
            {shortDate.format(lastDay)}
          </text>
        )}
        {line.length > 0 && (
          <path
            className="post-chart-line"
            d={line.join(" ")}
            fill="none"
            stroke="var(--accent)"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
        {points.map((point, index) => {
          if (point.value === null || point.carried) return null;
          const cx: number = xOf(index);
          const cy: number = yOf(point.value);
          return (
            <circle key={point.day} cx={cx} cy={cy} r={hovered === index ? 4.5 : 3} fill="var(--accent)">
              <title>
                {longDate.format(point.day)}: {point.value.toLocaleString(language)}
              </title>
            </circle>
          );
        })}
        {activePoint && hovered !== null && (
          <line
            x1={xOf(hovered)}
            x2={xOf(hovered)}
            y1={PAD.top}
            y2={PAD.top + plotH}
            stroke="var(--muted)"
            strokeDasharray="3 3"
          />
        )}
        <rect
          x={PAD.left}
          y={PAD.top}
          width={plotW}
          height={plotH + 6}
          fill="var(--color-transparent)"
          onPointerMove={(event) => {
            const bounds: DOMRect = event.currentTarget.getBoundingClientRect();
            if (!bounds.width) return;
            const fraction: number = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
            setHovered(Math.round(fraction * (points.length - 1)));
          }}
          onPointerLeave={() => setHovered(null)}
        />
      </svg>
      <figcaption className={styles.timelineCaption}>
        {activePoint ? (
          <>
            {longDate.format(activePoint.day)} ·{" "}
            <b>{activePoint.value === null ? tr(I18N_KEYS.NO_READING) : activePoint.value.toLocaleString(language)}</b>
          </>
        ) : firstSample > 0 && points[firstSample] ? (
          tr(I18N_KEYS.NO_READINGS_BEFORE_DATE, { date: longDate.format(points[firstSample].day) })
        ) : null}
      </figcaption>
    </figure>
  );
}
