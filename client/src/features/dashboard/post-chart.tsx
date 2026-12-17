import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { locale } from "@/shared/i18n";
import { compact } from "@/shared/utils";
import styles from "./dashboard.module.scss";
import type { MetricReading } from "./types";

type DayPoint = { day: number; value: number | null };
const dayMs: number = 86_400_000;

/** Represent local calendar dates on a UTC scale so daylight saving never changes day spacing. */
function calendarDay(at: number): number {
  const date: Date = new Date(at);
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}

export function dailyPoints(readings: MetricReading[], publishedAt: number | null, now: number): DayPoint[] {
  const latest: Map<number, MetricReading> = new Map();
  let firstReading: number = now;
  for (const reading of readings) {
    const day: number = calendarDay(reading.at);
    if ((latest.get(day)?.at ?? -Infinity) <= reading.at) latest.set(day, reading);
    firstReading = Math.min(firstReading, reading.at);
  }
  const last: number = calendarDay(now);
  const first: number = Math.min(last, calendarDay(publishedAt ?? firstReading));
  return Array.from({ length: (last - first) / dayMs + 1 }, (_, index) => {
    const day: number = first + index * dayMs;
    return { day, value: latest.get(day)?.value ?? null };
  });
}

export default function PostChart({
  readings,
  publishedAt,
  label,
}: {
  readings: MetricReading[];
  publishedAt: number | null;
  label: string;
}) {
  const points: DayPoint[] = dailyPoints(readings, publishedAt, Date.now());
  const language: string = locale();
  const shortDate: Intl.DateTimeFormat = new Intl.DateTimeFormat(language, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  const longDate: Intl.DateTimeFormat = new Intl.DateTimeFormat(language, {
    dateStyle: "medium",
    timeZone: "UTC",
  });

  return (
    <figure className={styles.chart} aria-label={label}>
      <ResponsiveContainer width="100%" height={180}>
        <LineChart data={points} margin={{ top: 8, right: 16, bottom: 4, left: 0 }} title={label}>
          <CartesianGrid vertical={false} stroke="var(--line)" />
          <XAxis
            dataKey="day"
            interval="preserveStartEnd"
            minTickGap={18}
            padding={{ left: 5, right: 5 }}
            tick={{ fill: "var(--muted)", fontSize: 11 }}
            tickLine={false}
            axisLine={{ stroke: "var(--line)" }}
            tickFormatter={(day: number) => shortDate.format(day)}
          />
          <YAxis
            allowDecimals={false}
            width={40}
            tick={{ fill: "var(--muted)", fontSize: 11 }}
            tickFormatter={compact}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip
            filterNull={false}
            contentStyle={{ background: "var(--surface)", borderColor: "var(--line)", borderRadius: "var(--r-sm)" }}
            labelFormatter={(day) => (typeof day === "number" ? longDate.format(day) : String(day ?? ""))}
            formatter={(value) => (typeof value === "number" ? value.toLocaleString(language) : "—")}
          />
          <Line
            dataKey="value"
            name={label}
            stroke="var(--accent)"
            strokeWidth={2}
            dot={{ r: 3, strokeWidth: 0, fill: "var(--accent)" }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </figure>
  );
}
