"use client";

import { useBrowserTime } from "@/lib/use-browser-time";
import { ActionCard, type TimelineAction } from "./action-card";

function dateParts(dateValue: Date | string, localTime: boolean) {
  const date = new Date(dateValue);
  const year = localTime ? date.getFullYear() : date.getUTCFullYear();
  const monthIndex = localTime ? date.getMonth() : date.getUTCMonth();
  const day = localTime ? date.getDate() : date.getUTCDate();
  return { date, year, monthIndex, day, key: `${year}-${monthIndex}-${day}` };
}

function calendarLabel(dateValue: Date | string, localTime: boolean) {
  const { date, key, day } = dateParts(dateValue, localTime);
  const timeZone = localTime ? undefined : "UTC";
  const month = new Intl.DateTimeFormat("en-US", { month: "short", timeZone }).format(date).toUpperCase();
  const weekday = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone }).format(date).toUpperCase();
  // A response delivered across midnight must still match the first client render.
  let relative = weekday;
  if (localTime) {
    const today = dateParts(new Date(), true);
    const yesterday = dateParts(new Date(today.year, today.monthIndex, today.day - 1), true);
    if (key === today.key) relative = "TODAY";
    else if (key === yesterday.key) relative = "YESTERDAY";
  }
  const accessible = new Intl.DateTimeFormat("en-US", { dateStyle: "full", timeZone }).format(date);
  return { month, day, relative, accessible };
}

export function FeedTimeline({ actions, queryString, basePath = "/feed" }: { actions: TimelineAction[]; queryString: string; basePath?: string }) {
  const localTime = useBrowserTime();
  const groups = new Map<string, { date: Date | string; actions: TimelineAction[] }>();

  for (const action of actions) {
    const key = dateParts(action.occurredAt, localTime).key;
    const group = groups.get(key);
    if (group) group.actions.push(action);
    else groups.set(key, { date: action.occurredAt, actions: [action] });
  }

  return <section className="feed" aria-label="Agent actions">
    {Array.from(groups.values()).map(group => {
      const label = calendarLabel(group.date, localTime);
      // Keep the links mounted when the same group acquires a different local date.
      return <div className="day-group" key={group.actions[0].id}>
        <div className="calendar-day" role="heading" aria-level={basePath.startsWith("/agents/") ? 3 : 2} aria-label={label.accessible}><span>{label.month}</span><strong>{label.day}</strong><small>{label.relative}</small></div>
        <div className="action-list">{group.actions.map((action) => <ActionCard key={action.id} action={action} queryString={queryString} basePath={basePath} localTime={localTime} />)}</div>
      </div>;
    })}
  </section>;
}
