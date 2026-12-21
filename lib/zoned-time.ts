export function validTimeZone(value: string | null | undefined) {
  if (!value) return null;
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return value;
  } catch {
    return null;
  }
}

export function zonedParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find(part => part.type === type)?.value);
  return { year: read("year"), month: read("month"), day: read("day"), hour: read("hour"), minute: read("minute"), second: read("second") };
}

export function instantForZonedLocal(timeZone: string, year: number, month: number, day: number, hour: number, minute = 0) {
  let utc = Date.UTC(year, month - 1, day, hour, minute, 0);
  for (let i = 0; i < 4; i++) {
    const parts = zonedParts(new Date(utc), timeZone);
    const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
    utc += Date.UTC(year, month - 1, day, hour, minute, 0) - asUtc;
  }
  return new Date(utc);
}

export function zonedHour(date: Date, timeZone: string) {
  return zonedParts(date, validTimeZone(timeZone) ?? "UTC").hour;
}

export function resolveWatchTimeZone(watchTimeZone?: string | null, workspaceTimeZone?: string | null) {
  return validTimeZone(watchTimeZone) ?? validTimeZone(workspaceTimeZone) ?? "UTC";
}
