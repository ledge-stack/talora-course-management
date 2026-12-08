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
