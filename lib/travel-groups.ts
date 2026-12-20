export type Member = {
  id: string;
  name: string;
  // Keep the original storage field so existing grants carry over.
  canConfirmDates?: boolean;
  avatar?: number;
  // Only recorded busy days restrict availability.
  months: Record<string, string[]>;
  reasons?: Record<string, string>;
};
export function canManageTrips(ownerId: string, member?: Member) {
  return member?.id === ownerId || member?.canConfirmDates === true;
}
export const avatarCount = 24;
// Legacy groups get the same assignments on each read until their next write.
export function assignAvatars(members: Member[]) {
  const counts = Array<number>(avatarCount).fill(0);
  for (const member of members) {
    const id = member.avatar;
    if (id !== undefined && Number.isInteger(id) && id >= 0 && id < avatarCount)
      counts[id]++;
    else delete member.avatar;
  }
  for (const member of members) {
    if (member.avatar !== undefined) continue;
    let id = (parseInt(member.id.slice(-6), 16) || 0) % avatarCount;
    const min = Math.min(...counts);
    while (counts[id] !== min) id = (id + 1) % avatarCount;
    member.avatar = id;
    counts[id]++;
  }
}
export const maxTripMemo = 1000;
export type Idea = {
  memo?: string;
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
  adminPreview?: boolean;
  profileProtected?: boolean;
  groupPassword?: string;
  profilePassword?: string;
  groupPasswordSet?: boolean;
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
export function tripDateStatus(
  day: string,
  trip: Pick<Idea, 'allowedDays' | 'blockedDays'>,
) {
  if (
    trip.blockedDays?.includes(day) ||
    (trip.allowedDays?.length && !trip.allowedDays.includes(day))
  )
    return 'blocked';
  return 'allowed';
}

export type AvailabilityChange = {
  day: string;
  busy: boolean;
  reason: string;
  previousBusy: boolean;
  previousReason: string;
};
export const MAX_BUSY_DAYS = 366;

export function confirmedTripOn(ideas: Idea[], day: string) {
  return ideas.find(
    (idea) =>
      idea.start &&
      day >= idea.start &&
      day <= datePlus(idea.start, idea.nights),
  );
}

export function canStart(
  members: Member[],
  start: string,
  nights: number,
  today: string,
  constraints?: Pick<Idea, 'allowedDays' | 'blockedDays'>,
  confirmed: Idea[] = [],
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
    if (!validMonth(day.slice(0, 7), today) || confirmedTripOn(confirmed, day))
      return false;
    if (constraints && tripDateStatus(day, constraints) === 'blocked')
      return false;
    if (members.some((member) => member.months[day.slice(0, 7)]?.includes(day)))
      return false;
  }
  return true;
}
