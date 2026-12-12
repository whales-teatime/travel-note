export type Member = {
  id: string;
  name: string;
  // Missing month means no response. [] explicitly means available all month.
  months: Record<string, string[]>;
  reasons?: Record<string, string>;
};
export type Idea = {
  id: string;
  title: string;
  nights: number;
  author: string;
  planId?: string;
  start?: string;
  allowedDays?: string[];
  blockedDays?: string[];
};
export type GroupEntry = { id: string; name: string; locked: boolean };
export type Group = {
  id: string;
  revision: number;
  name: string;
  owner: string;
  members: Member[];
  ideas: Idea[];
  me?: string;
  locked: boolean;
  invite?: string;
  profileProtected?: boolean;
};
export const invitePattern = /^[0-9a-f]{36}$/;
export function koreaToday(now = Date.now()) {
  return new Date(now + 9 * 3600000).toISOString().slice(0, 10);
}
export function datePlus(date: string, days: number) {
  return new Date(Date.parse(date) + days * 86400000)
    .toISOString()
    .slice(0, 10);
}
export function monthPlus(month: string, offset: number) {
  const date = new Date(month + '-01T00:00:00Z');
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}
export function monthDates(month: string) {
  const count = new Date(
    Date.parse(monthPlus(month, 1) + '-01') - 86400000,
  ).getUTCDate();
  return Array.from(
    { length: count },
    (_, i) => month + '-' + String(i + 1).padStart(2, '0'),
  );
}
export function validMonth(value: unknown, today: string): value is string {
  const first = today.slice(0, 7);
  return (
    typeof value === 'string' &&
    /^\d{4}-(0[1-9]|1[0-2])$/.test(value) &&
    value >= first &&
    value <= monthPlus(first, 23)
  );
}
export function canStart(
  members: Member[],
  start: string,
  nights: number,
  today: string,
  constraints?: Pick<Idea, 'allowedDays' | 'blockedDays'>,
) {
  if (
    !members.length ||
    start < today ||
    !validMonth(start.slice(0, 7), today) ||
    !monthDates(start.slice(0, 7)).includes(start)
  )
    return false;
  for (let i = 0; i <= nights; i++) {
    const day = datePlus(start, i);
    if (constraints?.blockedDays?.includes(day)) return false;
    if (
      constraints?.allowedDays?.length &&
      !constraints.allowedDays.includes(day)
    )
      return false;
    if (
      !members.every((m) => {
        const busy = m.months[day.slice(0, 7)];
        return busy && !busy.includes(day);
      })
    )
      return false;
  }
  return true;
}
