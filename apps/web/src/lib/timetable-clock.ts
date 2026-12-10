export const timetableDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const campusClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Kampala', weekday: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function campusTime(now: Date) {
  const parts = campusClock.formatToParts(now);
  const part = (name: Intl.DateTimeFormatPartTypes) => parts.find(item => item.type === name)?.value;
  return {
    day: timetableDays.indexOf(part('weekday') ?? '') + 1,
    minute: Number(part('hour')) * 60 + Number(part('minute')),
  };
}

export function nextTimetableEvent<T extends { dayOfWeek: number; startTime: string }>(events: readonly T[], now: Date): T | undefined {
  const clock = campusTime(now);
  const week = 7 * 1440;
  const current = (clock.day - 1) * 1440 + clock.minute;
  const distance = ({ dayOfWeek, startTime }: T) => {
    const [hour, minute] = startTime.split(':').map(Number);
    return ((dayOfWeek - 1) * 1440 + hour * 60 + minute - current + week) % week;
  };
  return [...events].sort((a, b) => distance(a) - distance(b))[0];
}

// Represent a Kampala calendar day at UTC midnight to make week arithmetic independent of the browser zone.
const campusCalendar = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Kampala', year: 'numeric', month: '2-digit', day: '2-digit',
});
export const timetableDayMs = 86_400_000;

export function campusCalendarDay(date: Date) {
  const values = Object.fromEntries(campusCalendar.formatToParts(date).map(part => [part.type, part.value]));
  return Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day));
}

export function timetableWeekStart(day: number) {
  return day - ((new Date(day).getUTCDay() + 6) % 7) * timetableDayMs;
}
