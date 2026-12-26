import classes from "@/features/autopilot/styles/classes";
import { dayDate, dayKey, daysFrom, twoWeeks } from "@/features/autopilot/utils/calendar-days";
import type { CalendarItem } from "@/features/autopilot/utils/calendar-items";
import { Button, Icon, IconButton, MediaPoster, Panel } from "@/shared/components";
import { I18N_KEYS, locale, tr, type TranslationKey } from "@/shared/i18n";
import { joinClasses } from "@/shared/styles/join-classes";
import type { State } from "@/shared/types";
import { resultPreview } from "@/shared/utils";
import { useState, type JSX } from "react";

const STATE_LABELS: Record<CalendarItem["state"], TranslationKey> = {
  scheduled: I18N_KEYS.SCHEDULED,
  published: I18N_KEYS.PUBLISHED,
  failed: I18N_KEYS.FAILED,
  waiting: I18N_KEYS.WAITING_FOR_YOUR_YES,
};

/** One post on its day: a small picture, the time, and its state as a color and in words for screen readers. */
function CalendarPost({
  item,
  timeZone,
  onOpen,
}: {
  item: CalendarItem;
  timeZone: string;
  onOpen: () => void;
}): JSX.Element {
  const time: string = new Date(item.at).toLocaleTimeString(locale(), { timeZone, hour: "2-digit", minute: "2-digit" });
  const state: string = tr(STATE_LABELS[item.state]);
  const [first] = item.results;
  return (
    <button
      type="button"
      className={joinClasses(classes.calendarPost, classes[item.state])}
      title={state}
      aria-label={`${time}, ${state}`}
      disabled={!item.publication}
      onClick={onOpen}
    >
      {first && <MediaPoster item={resultPreview(first.file)} />}
      <span>{time}</span>
    </button>
  );
}

/** Two weeks of posts. Days ahead without one stand out, because they are what is left to do. */
export function PostCalendar({
  items,
  timeZone,
  onOpen,
}: {
  items: readonly CalendarItem[];
  timeZone: string;
  onOpen: (item: CalendarItem) => void;
}): JSX.Element {
  const [weeks, setWeeks]: State<number> = useState(0);
  const today: string = dayKey(Date.now(), timeZone);
  const byDay: Map<string, CalendarItem[]> = new Map();
  for (const item of items) {
    const day: string = dayKey(item.at, timeZone);
    byDay.set(day, [...(byDay.get(day) ?? []), item]);
  }
  const covered: number = daysFrom(today, 7).filter((day) =>
    byDay.get(day)?.some(({ state }) => state === "scheduled" || state === "published"),
  ).length;
  const nameOf = (day: string): string =>
    new Date(dayDate(day)).toLocaleDateString(locale(), {
      timeZone: "UTC",
      weekday: "short",
      day: "numeric",
      month: "short",
    });
  return (
    <Panel
      title={tr(I18N_KEYS.DAYS_WITH_POST_VALUE1, { value1: covered })}
      extra={
        <div className={classes.calendarNav}>
          <IconButton aria-label={tr(I18N_KEYS.EARLIER_WEEKS)} onClick={() => setWeeks(weeks - 2)}>
            <Icon name="chevron-left" size={18} />
          </IconButton>
          <Button disabled={weeks === 0} onClick={() => setWeeks(0)}>
            {tr(I18N_KEYS.THIS_WEEK)}
          </Button>
          <IconButton aria-label={tr(I18N_KEYS.LATER_WEEKS)} onClick={() => setWeeks(weeks + 2)}>
            <Icon name="chevron-right" size={18} />
          </IconButton>
        </div>
      }
    >
      <ol className={classes.calendar} aria-label={tr(I18N_KEYS.CALENDAR)}>
        {twoWeeks(today, weeks).map((day) => {
          const posts: CalendarItem[] = byDay.get(day) ?? [];
          return (
            <li
              key={day}
              className={joinClasses(
                day < today ? classes.past : "",
                !posts.length && day >= today ? classes.free : "",
              )}
              aria-current={day === today ? "date" : undefined}
            >
              <time dateTime={day}>{nameOf(day)}</time>
              {posts.map((item) => (
                <CalendarPost key={item.id} item={item} timeZone={timeZone} onOpen={() => onOpen(item)} />
              ))}
              {!posts.length && day >= today && <span className={classes.muted}>{tr(I18N_KEYS.DAY_WITHOUT_POST)}</span>}
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}
