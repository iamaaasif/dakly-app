export type Festival = {
  name: string;
  // A greeting for a festival, or an offer for a sale day.
  purpose: 'greeting' | 'sale';
  // YYYY-MM-DD in Dhaka. Dates that follow the moon can move by a day.
  date: string;
};

type YearCalendar = { year: number; source: string; festivals: Festival[] };

// One list per year, copied from the government's published holiday list when it comes out. Add
// the next year's list when it is published; a year with no list shows no suggestions.
export const festivalCalendar: YearCalendar[] = [
  {
    year: 2026,
    // The 2026 holiday notice could not be opened, so these two are the fixed national days.
    source: 'Fixed national days (Victory Day is 16 December, Christmas is 25 December)',
    festivals: [
      { name: 'Victory Day', purpose: 'greeting', date: '2026-12-16' },
      { name: 'Christmas', purpose: 'greeting', date: '2026-12-25' },
    ],
  },
  {
    year: 2027,
    source:
      'Prothom Alo English, 5 Nov 2026, "Public holidays 2027: Dates, Eid timings and duration", from the cabinet-approved 2027 holiday list. 11.11 is a sale day by its name.',
    festivals: [
      { name: 'International Mother Language Day', purpose: 'greeting', date: '2027-02-21' },
      { name: 'Eid ul-Fitr', purpose: 'greeting', date: '2027-03-10' },
      { name: 'Independence Day', purpose: 'greeting', date: '2027-03-26' },
      { name: 'Pohela Boishakh', purpose: 'greeting', date: '2027-04-14' },
      { name: 'Eid ul-Adha', purpose: 'greeting', date: '2027-05-17' },
      { name: 'Bijoya Dashami (Durga Puja)', purpose: 'greeting', date: '2027-10-10' },
      { name: '11.11 sale', purpose: 'sale', date: '2027-11-11' },
      { name: 'Victory Day', purpose: 'greeting', date: '2027-12-16' },
      { name: 'Christmas', purpose: 'greeting', date: '2027-12-25' },
    ],
  },
];

const DAY_MS = 86_400_000;

function dayNumber(dayKey: string) {
  return Date.parse(`${dayKey}T00:00:00Z`) / DAY_MS;
}

export type UpcomingFestival = Festival & { daysAway: number };

// Festivals from today up to `withinDays` ahead, soonest first. `todayKey` is the Dhaka day.
export function upcomingFestivals(todayKey: string, withinDays: number, limit: number) {
  const today = dayNumber(todayKey);
  return festivalCalendar
    .flatMap(({ festivals }) => festivals)
    .map((festival): UpcomingFestival => ({
      ...festival,
      daysAway: dayNumber(festival.date) - today,
    }))
    .filter(({ daysAway }) => daysAway >= 0 && daysAway <= withinDays)
    .sort((a, b) => a.daysAway - b.daysAway)
    .slice(0, limit);
}
