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
