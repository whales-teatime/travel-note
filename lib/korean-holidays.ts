import { datePlus } from './travel-groups';

// Korean public holidays. Annual notices can override lunar dates and add one-off holidays.
const lunarDates: Record<number, string[]> = {
  2026: ['02-17', '05-24', '09-25'],
  2027: ['02-07', '05-13', '09-15'],
  2028: ['01-27', '05-02', '10-03'],
};
function festivals(year: number) {
  const known = lunarDates[year];
  if (known) return known.map((d) => year + '-' + d);
  const lunar = new Intl.DateTimeFormat('en-US-u-ca-dangi', {
    month: 'numeric',
    day: 'numeric',
    timeZone: 'UTC',
  });
  if (lunar.resolvedOptions().calendar !== 'dangi') return [];
  return [
    ['01-20', '1/1'],
    ['04-25', '4/8'],
    ['09-05', '8/15'],
  ].map(([from, target]) => {
    for (let n = 0; n < 45; n++) {
      const day = datePlus(year + '-' + from, n);
      if (lunar.format(new Date(day)) === target) return day;
    }
    return '';
  });
}
export function koreanHolidays(year: number, en: boolean) {
  const result = new Map<string, string>();
  const substitutes: string[] = [];
  function add(
    date: string,
    ko: string,
    english: string,
    rule: 'weekend' | 'festival' | 'none' = 'weekend',
  ) {
    const name = en ? english : ko;
    const prior = result.get(date);
    result.set(date, prior ? prior + ' · ' + name : name);
    const weekday = new Date(date).getUTCDay();
    if (
      rule !== 'none' &&
      (weekday === 0 ||
        (weekday === 6 && rule === 'weekend') ||
        (prior && weekday !== 6))
    )
      substitutes.push(date);
  }
  const y = year + '-';
  add(y + '01-01', '신정', "New Year's Day", 'none');
  add(y + '03-01', '삼일절', 'Independence Movement Day');
  add(y + '05-01', '노동절', 'Labor Day');
  add(y + '05-05', '어린이날', 'Children’s Day');
  add(y + '06-06', '현충일', 'Memorial Day', 'none');
  add(y + '07-17', '제헌절', 'Constitution Day');
  add(y + '08-15', '광복절', 'Liberation Day');
  add(y + '10-03', '개천절', 'National Foundation Day');
  add(y + '10-09', '한글날', 'Hangeul Day');
  add(y + '12-25', '성탄절', 'Christmas');
  if (year === 2026) add(y + '06-03', '지방선거', 'Local elections', 'none');
  if (year === 2028)
    add(y + '04-12', '국회의원선거', 'Legislative election', 'none');
  const [seollal, buddha, chuseok] = festivals(year);
  if (buddha) add(buddha, '부처님오신날', 'Buddha’s Birthday');
  for (const offset of [-1, 0, 1]) {
    if (seollal)
      add(
        datePlus(seollal, offset),
        offset ? '설 연휴' : '설날',
        'Seollal',
        'festival',
      );
    if (chuseok)
      add(
        datePlus(chuseok, offset),
        offset ? '추석 연휴' : '추석',
        'Chuseok',
        'festival',
      );
  }
  for (const date of substitutes.sort()) {
    let next = datePlus(date, 1);
    while (result.has(next) || [0, 6].includes(new Date(next).getUTCDay()))
      next = datePlus(next, 1);
    result.set(next, en ? 'Substitute holiday' : '대체공휴일');
  }
  return result;
}

// Annual gazette data compiled by https://github.com/hyunbinseo/holidays-kr
export type CalendarData = Record<string, Record<string, string[]>>;
const cacheKey = 'travel-kr-calendar-v1';
function koreaQuarter(time: number) {
  const date = new Date(time + 9 * 3600000);
  return date.getUTCFullYear() * 4 + Math.floor(date.getUTCMonth() / 3);
}
function validateCalendar(input: unknown): CalendarData {
  if (!input || typeof input !== 'object') throw Error('Invalid calendar');
  const valid: CalendarData = {};
  for (const [year, dates] of Object.entries(input)) {
    if (!/^\d{4}$/.test(year) || !dates || typeof dates !== 'object') continue;
    const entries = Object.entries(dates);
    if (
      entries.length < 15 ||
      entries.length > 60 ||
      !dates[year + '-01-01'] ||
      !dates[year + '-12-25']
    )
      continue;
    if (
      entries.every(
        ([day, names]) =>
          day.startsWith(year + '-') &&
          /^\d{4}-\d\d-\d\d$/.test(day) &&
          Number.isFinite(Date.parse(day)) &&
          datePlus(day, 0) === day &&
          Array.isArray(names) &&
          names.length > 0 &&
          names.length <= 5 &&
          names.every(
            (n) => typeof n === 'string' && n.trim() && n.length <= 64,
          ),
      )
    )
      valid[year] = dates;
  }
  if (!Object.keys(valid).length) throw Error('Missing holiday dates');
  return valid;
}
export async function refreshCalendar(
  signal: AbortSignal,
  apply: (data: CalendarData) => void,
) {
  let stored: CalendarData = {};
  try {
    const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
    if (cached) {
      stored = validateCalendar(cached.data);
      apply(stored);
      if (
        Number.isFinite(cached.time) &&
        koreaQuarter(cached.time) === koreaQuarter(Date.now())
      )
        return;
    }
  } catch {
    /* Storage is optional. */
  }
  try {
    const response = await fetch('https://holidays.hyunbin.page/basic.json', {
      signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-cache',
    });
    if (!response.ok) return;
    const data = { ...stored, ...validateCalendar(await response.json()) };
    if (signal.aborted) return;
    apply(data);
    localStorage.setItem(cacheKey, JSON.stringify({ time: Date.now(), data }));
  } catch {
    /* Keep the last validated calendar or the calculated dates. */
  }
}

export function calendarForYear(
  year: number,
  en: boolean,
  data?: CalendarData,
) {
  const dates = data?.[year];
  if (!dates) return koreanHolidays(year, en);
  const labels: Record<string, [string, string]> = {
    '1월 1일': ['신정', "New Year's Day"],
    '3ㆍ1절': ['삼일절', 'Independence Movement Day'],
    설날: ['설날', 'Seollal'],
    '설날 전날': ['설 연휴', 'Seollal'],
    '설날 다음 날': ['설 연휴', 'Seollal'],
    '부처님 오신 날': ['부처님오신날', 'Buddha’s Birthday'],
    어린이날: ['어린이날', 'Children’s Day'],
    노동절: ['노동절', 'Labor Day'],
    현충일: ['현충일', 'Memorial Day'],
    제헌절: ['제헌절', 'Constitution Day'],
    광복절: ['광복절', 'Liberation Day'],
    추석: ['추석', 'Chuseok'],
    '추석 전날': ['추석 연휴', 'Chuseok'],
    '추석 다음 날': ['추석 연휴', 'Chuseok'],
    개천절: ['개천절', 'National Foundation Day'],
    한글날: ['한글날', 'Hangeul Day'],
    기독탄신일: ['성탄절', 'Christmas'],
  };
  function label(name: string) {
    if (name.startsWith('대체공휴일'))
      return en ? 'Substitute holiday' : '대체공휴일';
    if (name.includes('선거')) return en ? 'Election Day' : name;
    if (name.startsWith('임시공휴일'))
      return en ? 'Temporary public holiday' : name;
    return Object.hasOwn(labels, name)
      ? labels[name][en ? 1 : 0]
      : en
        ? 'Public holiday'
        : name;
  }
  return new Map(
    Object.entries(dates).map(([day, names]) => [
      day,
      names.map(label).join(' · '),
    ]),
  );
}
