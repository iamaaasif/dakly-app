export type Festival = {
  name: string;
  // A greeting for a festival, or an offer for a sale day.
  purpose: 'greeting' | 'sale';
  // YYYY-MM-DD in Dhaka. Dates that follow the moon or the Bangla calendar can move by a day.
  date: string;
};

// Festival and sale days that shape a Bangladeshi shop's year. Listed by hand and not checked
// against a published calendar, so each year's dates are re-read before the year starts.
export const festivalCalendar: Festival[] = [
  { name: 'Victory Day', purpose: 'greeting', date: '2026-12-16' },
  { name: 'Winter season sale', purpose: 'sale', date: '2026-12-20' },
  { name: 'Christmas', purpose: 'greeting', date: '2026-12-25' },
  { name: 'New Year', purpose: 'greeting', date: '2027-01-01' },
  { name: 'Pohela Falgun', purpose: 'greeting', date: '2027-02-13' },
  { name: 'International Mother Language Day', purpose: 'greeting', date: '2027-02-21' },
  { name: 'Ramadan begins', purpose: 'greeting', date: '2027-02-08' },
  { name: 'Eid ul-Fitr', purpose: 'greeting', date: '2027-03-10' },
  { name: 'Independence Day', purpose: 'greeting', date: '2027-03-26' },
  { name: 'Pohela Boishakh', purpose: 'greeting', date: '2027-04-14' },
  { name: 'Eid ul-Adha', purpose: 'greeting', date: '2027-05-17' },
  { name: 'Durga Puja', purpose: 'greeting', date: '2027-10-09' },
  { name: '11.11 sale', purpose: 'sale', date: '2027-11-11' },
];

const DAY_MS = 86_400_000;

function dayNumber(dayKey: string) {
  return Date.parse(`${dayKey}T00:00:00Z`) / DAY_MS;
}

export type UpcomingFestival = Festival & { daysAway: number };

// Festivals from today up to `withinDays` ahead, soonest first.
export function upcomingFestivals(todayKey: string, withinDays: number, limit: number) {
  const today = dayNumber(todayKey);
  return festivalCalendar
    .map((festival): UpcomingFestival => ({
      ...festival,
      daysAway: dayNumber(festival.date) - today,
    }))
    .filter(({ daysAway }) => daysAway >= 0 && daysAway <= withinDays)
    .sort((a, b) => a.daysAway - b.daysAway)
    .slice(0, limit);
}
