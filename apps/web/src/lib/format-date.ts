const DAY_MS = 24 * 60 * 60 * 1000;

export function formatDateTime(value: string): string {
  const formatted = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Dhaka',
  }).format(parseInstant(value));
  return `${formatted} (Asia/Dhaka)`;
}

const relativeTime = new Intl.RelativeTimeFormat('en', { numeric: 'always' });

export function formatRelativeTime(value: string, now = Date.now()): string {
  const minutes = Math.trunc((parseInstant(value) - now) / 60_000);
  const hours = Math.trunc(minutes / 60);
  if (Math.abs(hours) >= 24) return relativeTime.format(Math.trunc(hours / 24), 'day');
  if (hours) return relativeTime.format(hours, 'hour');
  return minutes ? relativeTime.format(minutes, 'minute') : 'Just now';
}

export function formatDate(value: string, reference: string, timeZone = 'Asia/Dhaka'): string {
  const instant = parseInstant(value);
  const date = calendarDate(instant, timeZone);
  const today = calendarDate(parseInstant(reference), timeZone);
  if (date.day === today.day) return 'Today';
  if (date.day === today.day - 1) return 'Yesterday';

  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: 'numeric',
    month: 'short',
    ...(date.year === today.year ? {} : { year: 'numeric' }),
  }).format(instant);
}

export function formatCalendarDate(value: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone, dateStyle: 'full' }).format(
    parseInstant(value),
  );
}

export function localHour(value: string, timeZone: string): number {
  return Number(
    new Intl.DateTimeFormat('en-GB', { timeZone, hour: 'numeric', hourCycle: 'h23' }).format(
      parseInstant(value),
    ),
  );
}

export function formatTime(value: string, timeZone = 'Asia/Dhaka'): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
    .format(parseInstant(value))
    .toLowerCase();
}

function parseInstant(value: string): number {
  const components = /^([+-]\d{6}|\d{4})-(\d{2})-(\d{2})T/i.exec(value);
  const timestamp = Date.parse(value);
  if (!components || !/(?:Z|[+-]\d{2}:\d{2})$/i.test(value) || !Number.isFinite(timestamp)) {
    throw new RangeError('Dates must be valid instants with an explicit UTC offset');
  }

  const year = Number(components[1]);
  const month = Number(components[2]);
  const day = Number(components[3]);
  const calendar = new Date(0);
  calendar.setUTCFullYear(year, month - 1, day);
  if (
    calendar.getUTCFullYear() !== year ||
    calendar.getUTCMonth() !== month - 1 ||
    calendar.getUTCDate() !== day
  ) {
    throw new RangeError('Dates must have a valid calendar date');
  }
  return timestamp;
}

function calendarDate(instant: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(instant);
  const year = Number(parts.find((part) => part.type === 'year')!.value);
  const month = Number(parts.find((part) => part.type === 'month')!.value);
  const day = Number(parts.find((part) => part.type === 'day')!.value);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return { year, day: date.getTime() / DAY_MS };
}

export function formatShortDate(value: string, timeZone = 'Asia/Dhaka'): string {
  return new Intl.DateTimeFormat('en-US', { timeZone, month: 'short', day: 'numeric' }).format(
    parseInstant(value),
  );
}

export function formatShortDateTime(value: string, timeZone = 'Asia/Dhaka'): string {
  return `${formatShortDate(value, timeZone)}, ${formatTime(value, timeZone)}`;
}

// "Friday, Nov 6 at 7:30 pm" on the shop's clock.
export function formatWeekdayDateTime(value: string, timeZone = 'Asia/Dhaka'): string {
  const day = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  }).format(parseInstant(value));
  return `${day} at ${formatTime(value, timeZone)}`;
}

export function formatTimeZone(timeZone: string): string {
  const offset = new Intl.DateTimeFormat('en', { timeZone, timeZoneName: 'longOffset' })
    .formatToParts(new Date())
    .find((part) => part.type === 'timeZoneName')
    ?.value.replace(/^GMT([+-])0?(\d+):00$/, 'GMT$1$2');
  const city = timeZone.split('/').at(-1)?.replaceAll('_', ' ') ?? timeZone;
  return offset ? `${city} time (${offset})` : `${city} time`;
}

const dhakaDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' });

// The Dhaka calendar day of an instant, as YYYY-MM-DD.
export function dhakaDayKey(value: string | Date): string {
  return dhakaDay.format(typeof value === 'string' ? new Date(value) : value);
}

export function shopDayKey(value: string, timeZone: string) {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(parseInstant(value));
}

export function shiftDayKey(dayKey: string, offset: number) {
  const date = new Date(`${dayKey}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

export function formatMonthYear(month: string): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${month}-01T00:00:00Z`));
}

export function formatDayLong(dayKey: string): string {
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'full', timeZone: 'UTC' }).format(
    new Date(`${dayKey}T00:00:00Z`),
  );
}

export function formatDayMonth(dayKey: string): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${dayKey}T00:00:00Z`));
}

// The Dhaka clock time of an instant, as HH:mm.
export function dhakaTimeOfDay(value: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dhaka',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(value));
}

// A calendar day written on a khata page, as "Nov 2".
export function formatMonthDay(dayKey: string): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${dayKey}T00:00:00Z`));
}

// The Dhaka calendar day of an instant, as "Oct 29".
export function formatDhakaMonthDay(value: string): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'Asia/Dhaka',
  }).format(new Date(value));
}

export function formatDateWithYear(value: string, timeZone = 'Asia/Dhaka'): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(parseInstant(value));
}

// "Oct 30" this year, "Jun 8, 2024" before, for timelines that run over many months.
export function formatDateSmart(value: string, now = Date.now(), timeZone = 'Asia/Dhaka'): string {
  return calendarDate(parseInstant(value), timeZone).year === calendarDate(now, timeZone).year
    ? formatShortDate(value, timeZone)
    : formatDateWithYear(value, timeZone);
}

// "Nov 26, 2026 at 5:14 AM", the way tables show when something was last edited.
export function formatDateAtTime(value: string, timeZone = 'Asia/Dhaka'): string {
  const instant = parseInstant(value);
  const date = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone }).format(instant);
  const time = new Intl.DateTimeFormat('en-US', { timeStyle: 'short', timeZone }).format(instant);
  return `${date} at ${time}`;
}

// "Sat, Nov 7 at 8:30 pm", for a post that goes out at a set time.
export function formatWeekdayAtTime(value: string, timeZone = 'Asia/Dhaka'): string {
  const day = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }).format(parseInstant(value));
  return `${day} at ${formatTime(value, timeZone)}`;
}

export function formatLongDate(value: string, timeZone = 'Asia/Dhaka'): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(parseInstant(value));
}

// For a period of calendar days (YYYY-MM-DD, no time zone): "31 Aug to 28 Nov 2026". The year shows
// on the start too when the two days are in different years.
export function formatDayRange(start: string, end: string): string {
  const show = (day: string, year: boolean) =>
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'UTC',
      day: 'numeric',
      month: 'short',
      ...(year ? { year: 'numeric' } : {}),
    }).format(parseInstant(`${day}T00:00:00Z`));
  return `${show(start, start.slice(0, 4) !== end.slice(0, 4))} to ${show(end, true)}`;
}

// A Dhaka calendar day as "Mon, Nov 30".
export function formatWeekdayDate(dayKey: string): string {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'Asia/Dhaka',
  }).format(new Date(`${dayKey}T12:00:00+06:00`));
}
