'use client';

import { useEffect, useMemo, useEffectEvent, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CalendarCheck2,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  LockKeyhole,
  Globe2,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useLanguage, tr } from '@/lib/i18n';
import { readJsonResponse } from '@/lib/client-json';
import {
  maxTripMemo,
  canManageTrips,
  canStart,
  confirmedTripOn,
  tripDateStatus,
  MAX_BUSY_DAYS,
  type AvailabilityChange,
  datePlus,
  invitePattern,
  koreaToday,
  monthDates,
  monthPlus,
  validMonth,
  type Group,
  type GroupEntry,
  type Idea,
} from '@/lib/travel-groups';
import {
  calendarForYear,
  refreshCalendar,
  type CalendarData,
} from '@/lib/korean-holidays';
import { Animal, AnimalPicker } from './animals';
import './groups.css';
import { celebrate, WhaleLoader } from '@/components/diary-motion';

type Entry = { id: string; name: string };
type Result = {
  group?: Group;
  locked?: { id: string; name: string; legacy: boolean };
  accessProof?: string;
  memberToken?: string;
  code?: string;
  editToken?: string;
  deleted?: boolean;
};
type TextFn = (ko: string, en: string) => string;
type Send = (data: Record<string, unknown>) => Promise<Group | undefined>;
const historyKey = 'travel-groups-v1';

function recent(): Entry[] {
  try {
    const data = JSON.parse(localStorage.getItem(historyKey) || '[]');
    return Array.isArray(data)
      ? data.filter(
          (g) => g && invitePattern.test(g.id) && typeof g.name === 'string',
        )
      : [];
  } catch {
    return [];
  }
}
function newKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(18)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}
function memberKey(id: string) {
  return 'travel-member-v1-' + id;
}
function duration(n: number, t: TextFn) {
  return n
    ? t(
        n + '박 ' + (n + 1) + '일',
        n + ' night' + (n === 1 ? '' : 's') + ' · ' + (n + 1) + ' days',
      )
    : t('당일치기', 'Day trip');
}
function errors(t: TextFn): Record<string, string> {
  return {
    duplicate: t(
      '이미 쓰는 이름이에요. 다른 별명으로 참여해 주세요.',
      'Name taken. Try another nickname.',
    ),
    full: t(
      '모임에 더 저장할 공간이 없어요.',
      'This group has reached its limit.',
    ),
    changed: t(
      '다른 사람이 먼저 변경했어요. 새로고침한 뒤 다시 확인해 주세요.',
      'This group changed. Refresh and check again.',
    ),
    missing: t(
      '모임이 없어요. 초대 링크를 확인해 주세요.',
      'Group not found. Check the invite link.',
    ),
    dates: t(
      '여행지와 모두 가능한 날짜를 다시 확인해 주세요.',
      'Check the destination and availability.',
    ),
    denied: t('권한을 확인해 주세요.', 'You do not have permission.'),
    'group-password': t(
      '모임 비밀번호를 확인해 주세요.',
      'Check the group password.',
    ),
    'profile-password': t(
      '별명 비밀번호를 확인해 주세요.',
      'Check your nickname password.',
    ),
    'legacy-profile': t(
      '이 별명은 비밀번호가 없어요. 처음 참여한 브라우저에서 설정해 주세요.',
      'Set a password in the browser where you originally joined.',
    ),
    invalid: t('입력한 내용을 다시 확인해 주세요.', 'Check your entries.'),
  };
}

export default function GroupsPage() {
  const { language } = useLanguage();
  const t: TextFn = (ko, en) => tr(language, ko, en);
  const [legacyGroups, setLegacyGroups] = useState<Entry[]>([]);
  const [locked, setLocked] = useState<Result['locked']>();
  const [profilePassword, setProfilePassword] = useState('');
  const [groupPassword, setGroupPassword] = useState('');
  const [selectedProfile, setSelectedProfile] = useState('');
  const [active, setActive] = useState<string | null>(null);
  const [group, setGroup] = useState<Group>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [problem, setProblem] = useState('');
  const [groupName, setGroupName] = useState('');
  const [name, setName] = useState('');
  const [invite, setInvite] = useState('');
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 3600);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const seq = useRef(0);
  const token = useRef('');
  const accessProof = useRef('');
  const inFlight = useRef(false);

  const send: Send = async (data) => {
    if (inFlight.current) return;
    inFlight.current = true;
    const request = ++seq.current;
    setBusy(true);
    setError('');
    setNotice('');
    setProblem('');
    try {
      const response = await fetch('/api/groups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...data,
          id: active,
          token: token.current,
          accessProof: accessProof.current,
          revision: group?.revision,
        }),
      });
      const result = await readJsonResponse<Result>(response);
      if (request !== seq.current) return;
      if (!response.ok) {
        setProblem(result.code || 'offline');
        if (response.status === 429)
          setError(t('잠시 후 다시 시도해 주세요.', 'Try again in a moment.'));
        return;
      }
      if (result.locked) {
        setLocked(result.locked);
        setGroup(undefined);
        return;
      }
      if (result.accessProof) accessProof.current = result.accessProof;
      if (result.memberToken) token.current = result.memberToken;
      const next = result.group;
      if ((result.deleted || data.action === 'leave') && active) {
        localStorage.removeItem(memberKey(active));
        window.location.assign('/groups');
        return;
      }
      if (!next) throw new Error();
      if (next.me) {
        localStorage.setItem(memberKey(next.id), token.current);
      }
      if (data.action === 'create') {
        window.history.replaceState(null, '', '#' + next.id);
        setActive(next.id);
      }
      if (result.editToken) {
        const planId = next.ideas.find((idea) => idea.id === data.idea)?.planId;
        if (planId) {
          localStorage.setItem(
            'route-note-edit-token-' + planId,
            result.editToken,
          );
          window.location.assign('/plan/' + planId);
        }
      }
      setLocked(undefined);
      setGroup(next);
      setSelectedProfile('');
      setProfilePassword('');
      setGroupPassword('');
      if (
        data.action === 'profile-password' ||
        data.action === 'group-password'
      ) {
        setNotice(t('비밀번호 설정을 저장했어요.', 'Password settings saved.'));
      }
      if (data.action === 'avatar')
        setNotice(t('캐릭터를 바꿨어요.', 'Avatar updated.'));
      if (data.action === 'trip-memo')
        setNotice(t('여행 메모를 저장했어요.', 'Trip note saved.'));
      if (data.action === 'confirm')
        setNotice(t('여행 날짜를 확정했어요.', 'Trip dates confirmed.'));
      if (data.action === 'set-confirm-permission') {
        const member = next.members.find((m) => m.id === data.member);
        if (member)
          setNotice(
            member.canConfirmDates
              ? t(
                  `${member.name} 님에게 여행 조정 권한을 줬어요.`,
                  `${member.name} can now manage trips.`,
                )
              : t(
                  `${member.name} 님의 여행 조정 권한을 회수했어요.`,
                  `${member.name} can no longer manage trips.`,
                ),
          );
      }
      if (data.action === 'month' || data.action === 'availability')
        setNotice(t('내 일정을 저장했어요.', 'Your availability is saved.'));
      if (data.action === 'read' && group)
        setNotice(t('최신 응답을 불러왔어요.', 'Responses updated.'));
      return next;
    } catch {
      if (request === seq.current)
        setError(
          t(
            '모임을 불러오거나 저장하지 못했어요. 연결과 브라우저 저장 설정을 확인해 주세요.',
            'Could not sync. Check your connection and browser storage.',
          ),
        );
    } finally {
      if (request === seq.current) {
        setBusy(false);
        inFlight.current = false;
      }
    }
  };
  useEffect(() => {
    const open = () => {
      setName('');
      setInvite('');
      setGroupName('');
      setLocked(undefined);
      setSelectedProfile('');
      setGroupPassword('');
      setProfilePassword('');
      accessProof.current = '';
      seq.current++;
      inFlight.current = false;
      setBusy(false);
      setProblem('');
      setError('');
      setNotice('');
      const hash = window.location.hash.slice(1);
      setGroup(undefined);
      setLegacyGroups(recent());
      const id = invitePattern.test(hash) ? hash : '';
      setActive(id);
      if (hash && !id) setProblem('missing');
      try {
        token.current = (id && localStorage.getItem(memberKey(id))) || newKey();
      } catch {
        setError('브라우저 저장 공간을 허용해 주세요. Enable browser storage.');
      }
    };
    open();
    window.addEventListener('hashchange', open);
    return () => {
      window.removeEventListener('hashchange', open);
    };
  }, []);
  const load = useEffectEvent(() => {
    if (!group) void send({ action: 'read' });
  });
  useEffect(() => {
    if (active) load();
  }, [active]);
  async function share() {
    if (!group?.invite) return;
    const url = window.location.origin + '/groups#' + group.invite;
    try {
      await navigator.clipboard.writeText(url);
      setNotice(
        t(
          '초대 링크를 복사했어요. 친구들에게 보내세요!',
          'Invite link copied. Send it to your friends!',
        ),
      );
    } catch {
      window.prompt(t('초대 링크를 복사하세요.', 'Copy this link.'), url);
    }
  }
  function switchProfile() {
    if (!group || !active) return;
    if (
      !window.confirm(
        t(
          '이 브라우저에서 내 별명으로 나갈까요? 저장한 일정은 남아요.',
          'Sign out of this nickname? Your saved dates will stay.',
        ),
      )
    )
      return;
    localStorage.removeItem(memberKey(active));
    localStorage.removeItem(memberKey(group.id));
    if (group.invite) localStorage.removeItem(memberKey(group.invite));
    window.location.reload();
  }

  const message =
    error ||
    (problem &&
      (errors(t)[problem] || t('다시 시도해 주세요.', 'Please try again.')));
  return (
    <main className="match-page">
      <header className="match-header">
        <div>
          <a href={active ? '/groups' : '/'}>
            <ArrowLeft />
            {active
              ? t('모임 목록', 'Groups')
              : t('여행을 떠나요', 'Let’s Travel')}
          </a>
          <span>
            <CalendarCheck2 />
            {t('근데 우리 언제 감?', 'So… when are we going?')}
          </span>
          {group?.me ? (
            <button className="mg-btn" onClick={share}>
              <Copy />
              {t('초대 링크', 'Copy invite')}
            </button>
          ) : (
            <span />
          )}
        </div>
      </header>
      <div className="match-wrap">
        {message ? (
          <div className="mg-note warning" role="alert">
            {message}{' '}
            {active && (
              <button type="button" onClick={() => window.location.reload()}>
                {t('다시 열기', 'Reload')}
              </button>
            )}
          </div>
        ) : (
          notice && <output className="mg-note">{notice}</output>
        )}
        {active === null || (active && !group && !locked && !message) ? (
          <output>
            <WhaleLoader />
            {t('달력을 펼치는 중…', 'Opening calendar…')}
          </output>
        ) : !active ? (
          <div className="mg-index">
            <section>
              <div className="mg-banner">
                <h1>{t('근데 우리 언제 감?', 'So… when are we going?')}</h1>
                <p>
                  {t(
                    '모임마다 달력 하나, 떠나고 싶은 여행은 여러 개.',
                    'One calendar for all your trip ideas.',
                  )}
                </p>
              </div>
              <GroupDirectory t={t} />
              {legacyGroups.length > 0 && (
                <details>
                  <summary>
                    {t(
                      '이 브라우저에 저장된 이전 모임',
                      'Groups saved in this browser',
                    )}
                  </summary>
                  {legacyGroups.map((g) => (
                    <div className="mg-recent" key={g.id}>
                      <a href={'#' + g.id}>
                        {g.name}
                        <ArrowRight />
                      </a>
                    </div>
                  ))}
                </details>
              )}
            </section>
            <section className="mg-card">
              <h2>
                <Users />
                {t('새 모임', 'New group')}
              </h2>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void send({
                    action: 'create',
                    groupName,
                    name,
                    groupPassword,
                    profilePassword,
                  });
                }}
              >
                <label>
                  {t('모임 이름', 'Group name')}
                  <input
                    required
                    maxLength={48}
                    placeholder={t('주말 원정대', 'Weekend explorers')}
                    value={groupName}
                    onChange={(e) => setGroupName(e.target.value)}
                  />
                </label>
                <label>
                  {t('내 별명', 'My nickname')}
                  <input
                    required
                    maxLength={24}
                    placeholder={t(
                      '친구들이 알아볼 이름',
                      'A name friends know',
                    )}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
                <PasswordField
                  label={t('내 별명 비밀번호', 'My nickname password')}
                  value={profilePassword}
                  onChange={setProfilePassword}
                  required
                  newPassword
                />
                <PasswordField
                  label={t('모임 비밀번호 (선택)', 'Group password (optional)')}
                  value={groupPassword}
                  onChange={setGroupPassword}
                  newPassword
                />
                <button
                  disabled={
                    busy ||
                    !name.trim() ||
                    !groupName.trim() ||
                    !profilePassword.trim()
                  }
                  className="mg-btn solid"
                >
                  <Plus />
                  {t('모임 만들기', 'Create group')}
                </button>
              </form>
              <p className="mg-hint">
                {t(
                  '목록에는 모임 이름이 보여요. 모임 비밀번호를 설정하면 일정은 비밀번호나 초대 링크로 열 수 있어요.',
                  'The directory shows your group name. Set a group password to require it or an invite link to see schedules.',
                )}
              </p>
              <details>
                <summary>
                  {t('초대 링크로 참여하기', 'Join with a link')}
                </summary>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const id = invite.trim().split('#').pop() || '';
                    if (invitePattern.test(id)) window.location.hash = id;
                    else setProblem('missing');
                  }}
                >
                  <input
                    aria-label={t('초대 링크', 'Invite link')}
                    required
                    placeholder={t('초대 링크 붙여넣기', 'Paste invite link')}
                    value={invite}
                    onChange={(e) => setInvite(e.target.value)}
                  />
                  <button className="mg-btn">{t('열기', 'Open')}</button>
                </form>
              </details>
            </section>
          </div>
        ) : locked ? (
          <section className="mg-card mg-join">
            <h1>{locked.name}</h1>
            {locked.legacy ? (
              <p>
                {t(
                  '기존 모임이에요. 초대 링크 또는 처음 참여한 브라우저에서 열어 주세요.',
                  'Open this existing group with an invite or the browser where you joined.',
                )}
              </p>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void send({ action: 'unlock', groupPassword });
                }}
              >
                <PasswordField
                  label={t('모임 비밀번호', 'Group password')}
                  value={groupPassword}
                  onChange={setGroupPassword}
                  required
                />
                <button
                  className="mg-btn solid"
                  disabled={busy || !groupPassword.trim()}
                >
                  {t('모임 열기', 'Open group')}
                </button>
              </form>
            )}
          </section>
        ) : group ? (
          <>
            {group.adminPreview && (
              <small>
                {t('관리자 열람 · 읽기 전용', 'Admin preview · Read only')}
              </small>
            )}
            {!group.me && !group.adminPreview && (
              <section className="mg-card mg-profile">
                <h2>{t('내 별명으로 참여', 'Continue as yourself')}</h2>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void send({
                      action: 'login',
                      member: selectedProfile,
                      profilePassword,
                    });
                  }}
                >
                  <label>
                    {t('내 별명 선택', 'Choose your nickname')}
                    <select
                      required
                      value={selectedProfile}
                      onChange={(e) => {
                        setSelectedProfile(e.target.value);
                        setProfilePassword('');
                      }}
                    >
                      <option value="">
                        {t('별명 선택', 'Select a nickname')}
                      </option>
                      {group.members.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  {selectedProfile && (
                    <PasswordField
                      label={t('내 별명 비밀번호', 'My nickname password')}
                      value={profilePassword}
                      onChange={setProfilePassword}
                      required
                    />
                  )}
                  <button
                    className="mg-btn solid"
                    disabled={
                      busy || !selectedProfile || !profilePassword.trim()
                    }
                  >
                    {t('내 일정 수정하기', 'Edit my availability')}
                  </button>
                </form>
                <details
                  onToggle={(e) => {
                    if (e.currentTarget.open) {
                      setSelectedProfile('');
                      setProfilePassword('');
                    }
                  }}
                >
                  <summary>
                    {t('새 별명으로 참여', 'Join with a new nickname')}
                  </summary>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void send({ action: 'join', name, profilePassword });
                    }}
                  >
                    <label>
                      {t('내 별명', 'My nickname')}
                      <input
                        required
                        maxLength={24}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                      />
                    </label>
                    <PasswordField
                      label={t('내 별명 비밀번호', 'My nickname password')}
                      value={profilePassword}
                      onChange={setProfilePassword}
                      required
                      newPassword
                    />
                    <button
                      className="mg-btn solid"
                      disabled={busy || !name.trim() || !profilePassword.trim()}
                    >
                      {t('모임 참여하기', 'Join group')}
                    </button>
                  </form>
                </details>
              </section>
            )}
            <Board
              key={group.id + ':' + (group.me || '')}
              group={group}
              t={t}
              send={send}
              busy={busy}
              en={language === 'en'}
              switchProfile={switchProfile}
            />
          </>
        ) : null}
      </div>
    </main>
  );
}

type BoardProps = {
  group: Group;
  t: TextFn;
  send: Send;
  busy: boolean;
  en: boolean;
  switchProfile: () => void;
};
function Board({ group, t, send, busy, en, switchProfile }: BoardProps) {
  const today = koreaToday(),
    first = today.slice(0, 7);
  const [month, setMonth] = useState(first);
  const [changes, setChanges] = useState<Record<string, AvailabilityChange>>(
    {},
  );
  const [range, setRange] = useState<{
    day: string;
    length: number;
    reason: string;
    before: Record<string, AvailabilityChange>;
  }>();
  const draft = Object.keys(changes).length > 0;
  const [selected, setSelected] = useState<string | null>('');
  const [start, setStart] = useState('');
  const [picking, setPicking] = useState('');
  const [mode, setMode] = useState<'view' | 'mark' | 'clear'>('view');
  const year = Number(month.slice(0, 4));
  const [published, setPublished] = useState<CalendarData>();
  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 6000);
    void refreshCalendar(controller.signal, setPublished).finally(() =>
      window.clearTimeout(timeout),
    );
    return () => controller.abort();
  }, []);
  const holidays = useMemo(
    () => calendarForYear(year, en, published),
    [year, en, published],
  );
  function toggleMode(next: 'mark' | 'clear') {
    setMode(mode === next ? 'view' : next);
    setPicking('');
    setStart('');
    setRange(undefined);
    setInspected('');
    setDropError('');
  }
  const [dragging, setDragging] = useState('');
  const [dragOver, setDragOver] = useState('');
  const [dropError, setDropError] = useState('');
  const calendarAnchor = useRef<HTMLElement>(null);
  const [adding, setAdding] = useState(false);
  const [building, setBuilding] = useState('');
  const [expandedTrip, setExpandedTrip] = useState('');
  const [editing, setEditing] = useState<Idea>();
  const [inspected, setInspected] = useState('');
  const me = group.members.find((m) => m.id === group.me);
  const owner = group.owner === me?.id;
  const manager = canManageTrips(group.owner, me);
  const [choosing, setChoosing] = useState(false);
  const dates = monthDates(month);
  const idea =
    selected === null
      ? undefined
      : (group.ideas.find((i) => i.id === selected && !i.start && !i.planId) ??
        group.ideas.find((i) => !i.start && !i.planId));
  const answered = group.members.filter((m) => m.months[month]).length;
  const choices = idea
    ? dates.filter((day) =>
        canStart(group.members, day, idea.nights, today, idea, group.ideas),
      )
    : [];
  const mine = (day: string) =>
    changes[day]?.busy ?? !!me?.months[day.slice(0, 7)]?.includes(day);
  const myReason = (day: string) =>
    changes[day]?.reason ?? me?.reasons?.[day] ?? '';
  const blocked = (day: string) =>
    group.members.filter((member) =>
      member === me ? mine(day) : member.months[day.slice(0, 7)]?.includes(day),
    );
  const format = (date: string) =>
    new Date(date).toLocaleDateString(en ? 'en-US' : 'ko-KR', {
      month: 'short',
      day: 'numeric',
      weekday: 'short',
      timeZone: 'UTC',
    });
  const monthlyTitle = new Date(month + '-01').toLocaleDateString(
    en ? 'en-US' : 'ko-KR',
    { year: 'numeric', month: 'long', timeZone: 'UTC' },
  );
  function editDay(
    target: Record<string, AvailabilityChange>,
    day: string,
    busyDay: boolean,
    reason: string,
  ) {
    const previousBusy = !!me?.months[day.slice(0, 7)]?.includes(day);
    const previousReason = me?.reasons?.[day] ?? '';
    if (busyDay === previousBusy && reason === previousReason)
      delete target[day];
    else
      target[day] = {
        day,
        busy: busyDay,
        reason,
        previousBusy,
        previousReason,
      };
  }

  function changeRange(
    day: string,
    length: number,
    reason: string,
    before: Record<string, AvailabilityChange>,
  ) {
    const next = { ...before };
    for (let offset = 0; offset < length; offset++)
      editDay(next, datePlus(day, offset), true, reason);
    if (Object.keys(next).length > MAX_BUSY_DAYS) {
      setDropError(
        t(
          '한 번에 최대 366일을 저장할 수 있어요. 먼저 변경 사항을 저장해 주세요.',
          'Save up to 366 changed days at a time.',
        ),
      );
      return;
    }
    setDropError('');
    setChanges(next);
    setRange({ day, length, reason, before });
  }

  function clearDayRange({ day, length, before }: NonNullable<typeof range>) {
    const next = { ...before };
    for (let offset = 0; offset < length; offset++)
      editDay(next, datePlus(day, offset), false, '');
    if (Object.keys(next).length > MAX_BUSY_DAYS) {
      setDropError(
        t(
          '한 번에 최대 366일을 저장할 수 있어요. 먼저 변경 사항을 저장해 주세요.',
          'Save up to 366 changed days at a time.',
        ),
      );
      return;
    }
    setDropError('');
    setChanges(next);
    setRange(undefined);
  }

  function tryDate(id: string, startDay: string) {
    setDropError('');
    setPicking('');
    setMode('view');
    setStart('');
    const trip = group.ideas.find(
      (item) => item.id === id && !item.start && !item.planId,
    );
    if (!trip) return;
    setSelected(id);
    if (draft) {
      setDropError(
        t(
          '내 일정 변경을 먼저 저장해 주세요.',
          'Save your availability changes first.',
        ),
      );
      return;
    }
    if (
      !canStart(group.members, startDay, trip.nights, today, trip, group.ideas)
    ) {
      for (let i = 0; i <= trip.nights; i++) {
        const day = datePlus(startDay, i);
        if (!canStart(group.members, day, 0, today, trip, group.ideas)) {
          const unavailable = group.members
            .filter((m) => m.months[day.slice(0, 7)]?.includes(day))
            .map((m) => m.name);
          const confirmed = confirmedTripOn(group.ideas, day);
          const reason =
            day < today
              ? t('지난 날짜예요.', 'This date has passed.')
              : confirmed
                ? t('확정된 여행과 겹쳐요. ', 'Overlaps a confirmed trip. ') +
                  confirmed.title
                : tripDateStatus(day, trip) === 'blocked'
                  ? t(
                      '이 여행의 가능 날짜에 포함되지 않아요.',
                      'This date is outside the trip’s available days.',
                    )
                  : unavailable.length
                    ? t('이 날 일정이 겹쳐요. ', 'Unavailable: ') +
                      unavailable.join(', ')
                    : t(
                        '달력에서 선택할 수 있는 범위를 벗어났어요.',
                        'This date is outside the calendar range.',
                      );
          setDropError(format(day) + ' · ' + reason);
          break;
        }
      }
      return;
    }
    setStart(startDay);
  }
  const [direction, setDirection] = useState(0);
  const [stamped, setStamped] = useState('');
  function change(offset: number) {
    setDirection(offset);
    setMonth(monthPlus(month, offset));
    setDropError('');
    setRange(undefined);
    setStart('');
    setInspected('');
  }
  async function saveAvailability() {
    if (
      await send({ action: 'availability', changes: Object.values(changes) })
    ) {
      setChanges({});
      if (mode === 'clear') setMode('view');
      setRange(undefined);
    }
  }
  const calendar = (
    <section className="mg-card mg-calendar" ref={calendarAnchor}>
      <div className="mg-row">
        <button
          className="mg-icon"
          aria-label={t('이전 달', 'Previous month')}
          disabled={busy || month === first}
          onClick={() => change(-1)}
        >
          <ChevronLeft />
        </button>
        <h2>{monthlyTitle}</h2>
        <button
          className="mg-icon"
          aria-label={t('다음 달', 'Next month')}
          disabled={busy || month === monthPlus(first, 23)}
          onClick={() => change(1)}
        >
          <ChevronRight />
        </button>
      </div>
      {picking && (
        <p className="mg-instruction">
          {t('여행 출발일을 눌러 주세요.', 'Choose a trip departure date.')}{' '}
          <button className="mg-text" onClick={() => setPicking('')}>
            {t('취소', 'Cancel')}
          </button>
        </p>
      )}
      <div className="mg-calendar-tools">
        <button
          className="mg-btn"
          disabled={busy}
          onClick={() => {
            setDirection(-1);
            setMonth(first);
            setInspected(today);
            setRange(undefined);
            setDropError('');
            setStart('');
            requestAnimationFrame(() =>
              calendarAnchor.current
                ?.querySelector<HTMLButtonElement>('[aria-current="date"]')
                ?.focus(),
            );
          }}
        >
          {t('오늘', 'Today')}
        </button>
        {me && (
          <>
            <button
              className="mg-btn"
              disabled={busy}
              aria-pressed={mode === 'clear'}
              onClick={() => toggleMode('clear')}
            >
              {mode === 'clear'
                ? t('날짜 취소 종료', 'Exit clearing')
                : t('안 되는 날짜 취소하기', 'Clear busy dates')}
            </button>
            <button
              className="mg-btn mg-mark-busy"
              disabled={busy}
              aria-pressed={mode === 'mark'}
              onClick={() => toggleMode('mark')}
            >
              {mode === 'mark'
                ? t('날짜 고르기 종료', 'Exit marking')
                : t('안 되는 날짜 고르기', 'Mark busy dates')}
            </button>
          </>
        )}
      </div>
      <div
        key={month}
        className={
          'mg-dates ' +
          (direction > 0 ? 'slide-next' : direction < 0 ? 'slide-prev' : '')
        }
      >
        {(en
          ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
          : Array.from('일월화수목금토')
        ).map((d) => (
          <b key={d}>{d}</b>
        ))}
        {dates.map((day, index) => {
          const holiday = holidays.get(day);
          const weekday = new Date(day).getUTCDay();
          const people = blocked(day),
            picked = mine(day);
          const unavailable = people
            .map((m) => {
              const reason = m === me ? myReason(day) : m.reasons?.[day];
              return reason ? m.name + ' (' + reason + ')' : m.name;
            })
            .join(', ');
          const confirmed = confirmedTripOn(group.ideas, day);
          const possible = !confirmed && !people.length && day >= today;
          const tripStatus =
            idea && !confirmed && day >= today
              ? tripDateStatus(day, idea)
              : undefined;
          const tripLabel =
            tripStatus === 'blocked'
              ? t('여행 불가', 'Trip blocked')
              : t('여행 가능', 'Trip allowed');
          const highlight =
            start &&
            idea &&
            day >= start &&
            day <= datePlus(start, idea.nights);
          return (
            <button
              key={day}
              disabled={busy}
              onDragOver={(e) => {
                if (dragging) {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  setDragOver(day);
                }
              }}
              onDragLeave={() =>
                setDragOver((current) => (current === day ? '' : current))
              }
              onDrop={(e) => {
                if (dragging) {
                  e.preventDefault();
                  tryDate(dragging, day);
                  setDragging('');
                  setDragOver('');
                }
              }}
              aria-current={day === today ? 'date' : undefined}
              aria-pressed={picked}
              aria-label={
                format(day) +
                (holiday ? ' · ' + holiday : '') +
                (confirmed ? ' · ' + confirmed.title : '') +
                (tripStatus ? ' · ' + tripLabel : '') +
                (unavailable ? ' · ' + unavailable : '')
              }
              title={[
                format(day),
                holiday,
                confirmed?.title,
                tripStatus && tripLabel,
                unavailable,
              ]
                .filter(Boolean)
                .join(' · ')}
              style={
                !index
                  ? { gridColumnStart: new Date(day).getUTCDay() + 1 }
                  : undefined
              }
              className={[
                picked ? 'mine' : '',
                people.length ? 'blocked' : '',
                possible
                  ? tripStatus === 'allowed'
                    ? 'trip-available'
                    : 'free'
                  : '',
                tripStatus === 'blocked' ? 'trip-unavailable' : '',
                highlight ? 'range' : '',
                confirmed ? 'confirmed-trip' : '',
                day === today ? 'today' : '',
                dragOver === day ? 'drop-target' : '',
                day < today ? 'past' : '',
              ].join(' ')}
              onClick={() => {
                setStart('');
                setInspected(day);
                if (picking) {
                  tryDate(picking, day);
                  return;
                }
                if (!me || day < today) return;
                if (mode === 'clear') {
                  if (picked)
                    clearDayRange({
                      day,
                      length: 1,
                      before: changes,
                      reason: '',
                    });
                  return;
                }
                if (mode === 'view' && !picked) return;
                setDropError('');
                if (range?.day !== day)
                  changeRange(day, 1, myReason(day), changes);
              }}
            >
              <span
                className={
                  'mg-day-number ' +
                  (holiday || weekday === 0
                    ? 'mg-red'
                    : weekday === 6
                      ? 'mg-blue'
                      : '')
                }
              >
                {Number(day.slice(-2))}
              </span>
              {holiday && <span className="mg-holiday">{holiday}</span>}
              {confirmed && (
                <span className="mg-approved-name">{confirmed.title}</span>
              )}
              {people.length > 0 && (
                <span className="mg-day-names">
                  {people.map((m) => m.name).join(', ')}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="mg-key">
        <span>{t('내가 안 돼요', 'I’m busy')}</span>
        <span>{t('다른 멤버가 안 돼요', 'Others busy')}</span>
        <span>{t('모두 가능', 'All free')}</span>
      </div>
      {idea && (
        <div className="mg-trip-key">
          <strong>{idea.title}</strong>
          <span>
            <i className="mg-trip-mark allowed" aria-hidden="true" />
            {t('여행 가능', 'Trip allowed')}
          </span>
          <span>
            <i className="mg-trip-mark blocked" aria-hidden="true" />
            {t('여행 불가', 'Trip blocked')}
          </span>
        </div>
      )}
      {dropError && (
        <p className="mg-date-error" role="alert">
          {dropError}
        </p>
      )}
      {inspected && (
        <div className="mg-day-detail">
          <strong>
            {format(inspected)}
            {holidays.has(inspected) && ' · ' + holidays.get(inspected)}
          </strong>
          {confirmedTripOn(group.ideas, inspected) && (
            <small>
              {t('확정된 여행', 'Confirmed trip')} ·{' '}
              {confirmedTripOn(group.ideas, inspected)?.title}
            </small>
          )}
          {idea && tripDateStatus(inspected, idea) === 'blocked' && (
            <small>
              {idea.title} · {t('여행 불가', 'Trip blocked')}
            </small>
          )}
          {!confirmedTripOn(group.ideas, inspected) &&
            !blocked(inspected).length &&
            (!idea || tripDateStatus(inspected, idea) === 'allowed') && (
              <small>
                {t(
                  '확정된 여행이나 불가 일정이 없어요.',
                  'No confirmed trips or busy days.',
                )}
              </small>
            )}
          {blocked(inspected).map((m) => {
            const reason =
              m === me ? myReason(inspected) : m.reasons?.[inspected];
            return (
              <small key={m.id}>
                {m.name}
                {reason && ' · ' + reason}
              </small>
            );
          })}
          {me && range?.day === inspected && (
            <div className="mg-busy-range">
              <label>
                {t('연속 불가 일수', 'Consecutive busy days')}
                <select
                  disabled={busy}
                  value={range.length}
                  onChange={(e) =>
                    changeRange(
                      range.day,
                      Number(e.target.value),
                      range.reason,
                      range.before,
                    )
                  }
                >
                  {Array.from(
                    { length: MAX_BUSY_DAYS },
                    (_, index) => index + 1,
                  )
                    .filter((length) =>
                      validMonth(
                        datePlus(range.day, length - 1).slice(0, 7),
                        today,
                      ),
                    )
                    .map((length) => (
                      <option key={length} value={length}>
                        {length}
                        {t('일', ' days')}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                {t('안 되는 사유 (선택)', 'Reason (optional)')}
                <input
                  disabled={busy}
                  maxLength={120}
                  value={range.reason}
                  onChange={(e) =>
                    changeRange(
                      range.day,
                      range.length,
                      e.target.value,
                      range.before,
                    )
                  }
                />
              </label>
              {range.length > 1 && (
                <small>
                  {format(range.day)} –{' '}
                  {format(datePlus(range.day, range.length - 1))}
                </small>
              )}
            </div>
          )}
        </div>
      )}
      {me && (
        <div className="mg-actions">
          {draft && (
            <button
              className="mg-text"
              disabled={busy}
              onClick={() => {
                setChanges({});
                setRange(undefined);
                setInspected('');
              }}
            >
              {t('되돌리기', 'Undo')}
            </button>
          )}
          <div className="mg-save-actions">
            {range?.day === inspected && range && (
              <button
                type="button"
                className="mg-btn mg-clear-busy"
                disabled={busy}
                onClick={() => clearDayRange(range)}
              >
                {range.length > 1
                  ? t('기간 불가 표시 취소', 'Clear busy period')
                  : t('불가 표시 취소', 'Clear busy day')}
              </button>
            )}
            <button
              className="mg-btn solid"
              disabled={busy || !draft}
              onClick={saveAvailability}
            >
              <Check />
              {t('내 일정 저장', 'Save my availability')}
            </button>
          </div>
        </div>
      )}
      <div className="mg-members">
        <div className="mg-row">
          <h3>
            <Users />
            {t('이번 달 응답', 'Responses')} {answered}/{group.members.length}
          </h3>
          <button
            className="mg-text"
            disabled={busy || !!draft}
            onClick={() => {
              setStart('');
              void send({ action: 'read' });
            }}
          >
            <RefreshCw />
            {t('새로고침', 'Refresh')}
          </button>
        </div>
        {me && choosing && (
          <AnimalPicker
            members={group.members}
            me={me}
            busy={busy}
            t={t}
            close={() => setChoosing(false)}
            select={async (avatar) => {
              if (await send({ action: 'avatar', avatar })) setChoosing(false);
            }}
          />
        )}
        {group.members.map((m) => (
          <div key={m.id} className="mg-person">
            <div className="mg-person-info">
              <Animal index={m.avatar ?? 0} />
              <strong>
                {m.name}
                {m.id === me?.id && t(' (나)', ' (me)')}
                {m.id === group.owner ? (
                  <em>{t('모임장', 'Host')}</em>
                ) : (
                  !owner &&
                  m.canConfirmDates && (
                    <em>{t('여행 조정', 'Trip coordinator')}</em>
                  )
                )}
              </strong>
              <span className={m.months[month] ? '' : 'pending'}>
                {!m.months[month]
                  ? t('가능', 'Available')
                  : !m.months[month].length
                    ? t('모두 가능', 'All free')
                    : t('불가 ', 'Busy ') +
                      m.months[month]
                        .map((d) => Number(d.slice(-2)))
                        .join(', ') +
                      t('일', '')}
              </span>
            </div>
            {m === me && (
              <button
                type="button"
                className="mg-text"
                aria-expanded={choosing}
                onClick={() => setChoosing(!choosing)}
              >
                <Pencil />
                {t('캐릭터 변경', 'Change avatar')}
              </button>
            )}
            {owner && m !== me && (
              <button
                type="button"
                role="switch"
                className="mg-confirm-permission"
                aria-label={t(
                  `${m.name} 님의 여행 조정 권한`,
                  `Allow ${m.name} to manage trips`,
                )}
                aria-checked={!!m.canConfirmDates}
                disabled={busy}
                onClick={() =>
                  void send({
                    action: 'set-confirm-permission',
                    member: m.id,
                    enabled: !m.canConfirmDates,
                  })
                }
              >
                {t('여행 조정 권한', 'Manage trips')}
              </button>
            )}
            {owner && m !== me && (
              <button
                className="mg-icon"
                disabled={busy}
                aria-label={m.name + t(' 내보내기', ' Remove member')}
                onClick={() => {
                  if (
                    window.confirm(
                      m.name +
                        t(
                          ' 님을 내보내고 응답을 지울까요? 링크로 다시 참여할 수 있어요.',
                          ' — remove this member and their responses? They can rejoin with the link.',
                        ),
                    )
                  )
                    void send({ action: 'kick', member: m.id });
                }}
              >
                <X />
              </button>
            )}
          </div>
        ))}
      </div>
    </section>
  );

  return (
    <>
      <div className="mg-title">
        <h1>{group.name}</h1>
        <span>
          <Users />
          {group.members.length}
          {t('명', ' members')}
        </span>
      </div>
      {(group.groupPasswordSet || group.profileProtected) && (
        <div className="mg-credentials">
          {group.groupPasswordSet && (
            <div className="mg-group-password">
              <strong>{t('모임 비밀번호', 'Group password')}</strong>
              {group.groupPassword ? (
                <code>{group.groupPassword}</code>
              ) : (
                <small>
                  {t(
                    '비밀번호로 한 번 입장하거나 모임장이 다시 저장하면 표시돼요.',
                    'Enter with the password once, or ask the host to save it again.',
                  )}
                </small>
              )}
            </div>
          )}
          {group.profileProtected && (
            <details className="mg-profile-password">
              <summary>
                {t('내 별명 비밀번호 보기', 'Show my nickname password')}
              </summary>
              {group.profilePassword ? (
                <code>{group.profilePassword}</code>
              ) : (
                <small>
                  {t(
                    '별명 비밀번호로 다시 로그인하거나 비밀번호 설정에서 저장하면 표시돼요.',
                    'Sign in again with your nickname password, or save it in password settings.',
                  )}
                </small>
              )}
            </details>
          )}
          {group.profileProtected && (
            <button
              type="button"
              className="mg-btn mg-switch-profile"
              disabled={busy}
              onClick={switchProfile}
            >
              {t('별명 전환', 'Switch nickname')}
            </button>
          )}
        </div>
      )}
      <div className="mg-board">
        {calendar}
        <aside>
          <section className="mg-card mg-ideas">
            <div className="mg-row">
              <h2>{t('여행 계획', 'Trip plans')}</h2>
              {me && (
                <button
                  className="mg-btn"
                  disabled={busy}
                  onClick={() => {
                    setEditing(undefined);
                    setAdding(!adding && !editing);
                  }}
                >
                  {adding || editing ? <X /> : <Plus />}
                  {adding || editing
                    ? t('닫기', 'Close')
                    : t('여행 추가', 'Add trip')}
                </button>
              )}
            </div>
            {(adding || editing) && (
              <IdeaForm
                key={editing?.id || 'new'}
                editing={editing}
                t={t}
                busy={busy}
                send={send}
                added={(id) => {
                  setAdding(false);
                  setEditing(undefined);
                  setSelected(id);
                  setStart('');
                }}
              />
            )}
            {!group.ideas.length && !adding && (
              <div className="mg-blank">
                <CalendarCheck2 />
                <strong>
                  {t('날짜는 나중에 정해도 돼요.', 'No dates needed yet.')}
                </strong>
                <p>
                  {t(
                    '여행 이름과 몇 박인지 먼저 적어 두세요.',
                    'Start with a name and number of nights.',
                  )}
                </p>
              </div>
            )}
            {[...group.ideas]
              .sort((a, b) => Number(!!a.start) - Number(!!b.start))
              .map((i) => (
                <div
                  className={
                    'mg-idea ' +
                    (idea === i ? 'active' : '') +
                    (i.start ? ' booked' : '') +
                    (stamped === i.id ? ' stamped' : '')
                  }
                  key={i.id}
                  draggable={!i.start && !i.planId && !busy}
                  onDragStart={(e) => {
                    if (!i.start && !i.planId) {
                      e.dataTransfer.setData('text/plain', i.title);
                      e.dataTransfer.effectAllowed = 'move';
                      setDragging(i.id);
                    }
                  }}
                  onDragEnd={() => {
                    setDragging('');
                    setDragOver('');
                  }}
                >
                  {i.start ? (
                    <div className="mg-confirmed-card">
                      <button
                        className="mg-confirmed-summary"
                        aria-expanded={expandedTrip === i.id}
                        onClick={() => {
                          setExpandedTrip(expandedTrip === i.id ? '' : i.id);
                          setBuilding('');
                        }}
                      >
                        <span>
                          <strong>{i.title}</strong>
                          <small>{t('날짜 확정됨', 'Dates confirmed')}</small>
                        </span>
                        <b className="diary-countdown">
                          {i.start === today
                            ? 'D-Day'
                            : i.start > today
                              ? 'D-' +
                                Math.round(
                                  (Date.parse(i.start) - Date.parse(today)) /
                                    86400000,
                                )
                              : datePlus(i.start, i.nights) >= today
                                ? t('여행 중', 'On trip')
                                : t('다녀옴', 'Past')}
                        </b>
                        {expandedTrip === i.id ? (
                          <ChevronDown />
                        ) : (
                          <ChevronRight />
                        )}
                      </button>
                      {expandedTrip === i.id && (
                        <div className="mg-confirmed-details">
                          <small>
                            {format(i.start)}
                            {i.nights > 0
                              ? ' – ' + format(datePlus(i.start, i.nights))
                              : ''}
                          </small>
                          <TripMemo
                            trip={i}
                            editable={manager || i.author === me?.id}
                            {...{ t, send, busy }}
                          />
                          {i.planId ? (
                            <a className="mg-btn" href={'/plan/' + i.planId}>
                              {t('세부 계획 열기', 'Open detailed plan')}
                              <ArrowRight />
                            </a>
                          ) : (
                            manager && (
                              <div className="mg-confirmed-actions">
                                <button
                                  className="mg-btn solid"
                                  disabled={busy}
                                  onClick={() =>
                                    setBuilding(building === i.id ? '' : i.id)
                                  }
                                >
                                  {building === i.id
                                    ? t('닫기', 'Close')
                                    : t(
                                        '세부 계획 세우기',
                                        'Create detailed plan',
                                      )}
                                </button>
                                <button
                                  className="mg-text"
                                  disabled={busy}
                                  onClick={async () => {
                                    if (
                                      window.confirm(
                                        t(
                                          '이 여행의 날짜 확정을 취소할까요?',
                                          'Release these confirmed dates?',
                                        ),
                                      )
                                    ) {
                                      if (
                                        await send({
                                          action: 'unconfirm',
                                          idea: i.id,
                                        })
                                      ) {
                                        setBuilding('');
                                        setExpandedTrip('');
                                      }
                                    }
                                  }}
                                >
                                  {t('날짜 확정 취소', 'Release dates')}
                                </button>
                              </div>
                            )
                          )}
                          {manager && building === i.id && !i.planId && (
                            <ConfirmForm
                              key={i.id}
                              idea={i}
                              start={i.start}
                              t={t}
                              send={send}
                              busy={busy}
                            />
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      <button
                        className="mg-select"
                        aria-pressed={idea === i}
                        onClick={() => {
                          setSelected(idea === i ? null : i.id);
                          setPicking('');
                          setStart('');
                          setDropError('');
                        }}
                      >
                        <span>
                          <strong>{i.title}</strong>
                          <small>{t('날짜 미정', 'Dates open')}</small>
                          {i.memo && (
                            <small className="mg-memo-preview">{i.memo}</small>
                          )}
                        </span>
                        <em>{duration(i.nights, t)}</em>
                      </button>
                      {(manager || i.author === me?.id) && (
                        <>
                          <button
                            className="mg-icon"
                            aria-label={i.title + t(' 수정', ' Edit')}
                            disabled={busy}
                            onClick={() => {
                              setAdding(false);
                              setEditing(editing?.id === i.id ? undefined : i);
                            }}
                          >
                            <Pencil />
                          </button>
                          <button
                            className="mg-icon"
                            aria-label={i.title + t(' 삭제', ' Remove')}
                            disabled={busy}
                            onClick={() => {
                              if (
                                window.confirm(
                                  i.title +
                                    t(
                                      ' 여행을 목록에서 지울까요?',
                                      ' — remove this idea?',
                                    ),
                                )
                              ) {
                                setEditing(undefined);
                                void send({ action: 'remove', idea: i.id });
                              }
                            }}
                          >
                            <Trash2 />
                          </button>
                        </>
                      )}
                    </>
                  )}
                </div>
              ))}
          </section>
          {idea && !editing && (
            <section className="mg-card mg-slots">
              <h2>{t('가능한 날짜', 'Available dates')}</h2>
              <p className="mg-hint">
                {idea.title} · {duration(idea.nights, t)}
              </p>
              <TripMemo
                key={idea.id}
                trip={idea}
                editable={manager || idea.author === me?.id}
                {...{ t, send, busy }}
              />
              <button
                className="mg-btn"
                disabled={busy}
                onClick={() => {
                  setDropError('');
                  setStart('');
                  setPicking(idea.id);
                  setMode('view');
                  setRange(undefined);
                  calendarAnchor.current?.scrollIntoView({ block: 'start' });
                }}
              >
                {t('달력에서 출발일 고르기', 'Choose a date on the calendar')}
              </button>
              {draft ? (
                <p>
                  {t(
                    '내 일정을 저장하면 다시 계산해요.',
                    'Save your dates to update suggestions.',
                  )}
                </p>
              ) : (
                <>
                  {!choices.length && (
                    <p>
                      {t(
                        '이번 달에는 모두 맞는 날짜가 없어요. 다른 달도 살펴보세요.',
                        'No matches yet. Try another month.',
                      )}
                    </p>
                  )}
                  {choices.length > 0 && (
                    <select
                      aria-label={t('출발일 선택', 'Select departure')}
                      value={choices.includes(start) ? start : ''}
                      disabled={busy}
                      onChange={(event) => {
                        if (event.target.value)
                          tryDate(idea.id, event.target.value);
                        else setStart('');
                      }}
                    >
                      <option value="">
                        {t('출발일 선택', 'Select departure')}
                      </option>
                      {choices.map((day) => (
                        <option key={day} value={day}>
                          {day}
                        </option>
                      ))}
                    </select>
                  )}
                  {choices.includes(start) && (
                    <div className="mg-departure-confirm">
                      <div className="mg-departure-selection">
                        <small>{idea.title}</small>
                        <strong>
                          {start}
                          {idea.nights
                            ? ' – ' + datePlus(start, idea.nights)
                            : ''}
                        </strong>
                      </div>
                      {manager ? (
                        <button
                          className="mg-btn solid"
                          disabled={busy}
                          onClick={async () => {
                            if (
                              await send({
                                action: 'confirm',
                                idea: idea.id,
                                start,
                              })
                            ) {
                              setStart('');
                              setStamped(idea.id);
                              requestAnimationFrame(() => {
                                const badge =
                                  document.querySelector<HTMLElement>(
                                    '.stamped .diary-countdown',
                                  );
                                if (
                                  badge &&
                                  badge.getBoundingClientRect().top <
                                    innerHeight &&
                                  badge.getBoundingClientRect().bottom > 0
                                )
                                  celebrate(badge);
                                else {
                                  const notice =
                                    document.querySelector<HTMLElement>(
                                      '.mg-note',
                                    );
                                  if (notice) celebrate(notice);
                                }
                              });
                              window.setTimeout(
                                () =>
                                  setStamped((current) =>
                                    current === idea.id ? '' : current,
                                  ),
                                1100,
                              );
                            }
                          }}
                        >
                          {t('날짜 확정', 'Confirm dates')}
                        </button>
                      ) : (
                        <small>
                          {t(
                            '모임장에게 여행 조정 권한을 요청하세요.',
                            'Ask the host for permission to manage trips.',
                          )}
                        </small>
                      )}
                      <button
                        type="button"
                        className="mg-icon"
                        disabled={busy}
                        aria-label={t('날짜 선택 취소', 'Clear selected date')}
                        onClick={() => setStart('')}
                      >
                        <X />
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>
          )}
        </aside>
      </div>
      {me && (
        <div className="mg-end">
          <GroupPasswords {...{ group, t, send, busy, owner }} />
          <button
            className="mg-text"
            disabled={busy}
            onClick={() => {
              if (
                window.confirm(
                  owner
                    ? t(
                        '모임과 멤버의 응답을 모두 삭제할까요? 확정한 계획은 남아요.',
                        'Delete this group and all responses? Saved plans remain.',
                      )
                    : t(
                        '내 응답을 지우고 모임에서 나갈까요?',
                        'Remove your responses and leave?',
                      ),
                )
              )
                void send({ action: owner ? 'delete' : 'leave' });
            }}
          >
            {owner
              ? t('모임 삭제', 'Delete group')
              : t('모임 나가기', 'Leave group')}
          </button>
        </div>
      )}
    </>
  );
}

function MemoField({
  value,
  change,
  t,
}: {
  value: string;
  change: (s: string) => void;
  t: TextFn;
}) {
  return (
    <label className="mg-memo-field">
      {t('여행 메모 (선택)', 'Trip note (optional)')}
      <textarea
        rows={3}
        maxLength={maxTripMemo}
        placeholder={t(
          '준비물이나 함께 정할 일을 적어 두세요.',
          'Add packing reminders or things to decide together.',
        )}
        value={value}
        onChange={(e) => change(e.target.value)}
      />
    </label>
  );
}

function TripMemo({
  trip,
  editable,
  t,
  send,
  busy,
}: {
  trip: Idea;
  editable: boolean;
  t: TextFn;
  send: Send;
  busy: boolean;
}) {
  const [draft, setDraft] = useState<string>();
  if (!editable && !trip.memo) return null;
  return (
    <div className="mg-trip-memo">
      {editable && draft !== undefined ? (
        <>
          <MemoField value={draft} change={setDraft} t={t} />
          <div className="mg-row">
            <button
              type="button"
              className="mg-text"
              disabled={busy}
              onClick={() => setDraft(undefined)}
            >
              {t('취소', 'Cancel')}
            </button>
            <button
              type="button"
              className="mg-btn solid"
              disabled={busy || draft.trim() === (trip.memo || '')}
              onClick={async () => {
                if (
                  await send({
                    action: 'trip-memo',
                    idea: trip.id,
                    memo: draft,
                  })
                )
                  setDraft(undefined);
              }}
            >
              {t('메모 저장', 'Save note')}
            </button>
          </div>
        </>
      ) : (
        <>
          {trip.memo && <p>{trip.memo}</p>}
          {editable && (
            <button
              type="button"
              className="mg-text"
              onClick={() => setDraft(trip.memo || '')}
            >
              <Pencil />
              {trip.memo
                ? t('메모 수정', 'Edit note')
                : t('메모 추가', 'Add note')}
            </button>
          )}
        </>
      )}
    </div>
  );
}

function IdeaForm({
  t,
  send,
  busy,
  added,
  editing,
}: {
  editing?: Idea;
  t: TextFn;
  send: Send;
  busy: boolean;
  added: (id: string) => void;
}) {
  const [title, setTitle] = useState(editing?.title || '');
  const [memo, setMemo] = useState(editing?.memo || '');
  const [nights, setNights] = useState(editing?.nights ?? 1);
  const [allowedDays, setAllowedDays] = useState(editing?.allowedDays || []);
  const [blockedDays, setBlockedDays] = useState(editing?.blockedDays || []);
  return (
    <form
      className="mg-subform"
      onSubmit={async (e) => {
        e.preventDefault();
        const result = await send({
          action: editing ? 'edit' : 'idea',
          idea: editing?.id,
          memo,
          title,
          nights,
          allowedDays,
          blockedDays,
        });
        if (result) added(editing?.id || result.ideas[0].id);
      }}
    >
      <label>
        {t('여행 이름', 'Trip name')}
        <input
          required
          maxLength={60}
          placeholder={t('강릉 바다 보러 가기', 'Seaside getaway')}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <MemoField value={memo} change={setMemo} t={t} />
      <TravelDateFields
        {...{ allowedDays, blockedDays, setAllowedDays, setBlockedDays, t }}
      />
      <div className="mg-row">
        <select
          aria-label={t('여행 기간', 'Duration')}
          value={nights}
          onChange={(e) => setNights(Number(e.target.value))}
        >
          {Array.from({ length: 31 }, (_, n) => (
            <option key={n} value={n}>
              {duration(n, t)}
            </option>
          ))}
        </select>
        <button disabled={busy || !title.trim()} className="mg-btn solid">
          {editing ? t('수정', 'Update') : t('추가', 'Add')}
        </button>
      </div>
    </form>
  );
}
function ConfirmForm({
  idea,
  start,
  t,
  send,
  busy,
}: {
  idea: Idea;
  start: string;
  t: TextFn;
  send: Send;
  busy: boolean;
}) {
  const [mode, setMode] = useState('naver');
  const [destination, setDestination] = useState('');
  const [password, setPassword] = useState('');
  return (
    <form
      className="mg-subform"
      onSubmit={(e) => {
        e.preventDefault();
        void send({
          action: 'build-plan',
          idea: idea.id,
          destination,
          mode,
          password,
        });
      }}
    >
      <strong>
        {start}
        {idea.nights ? ' – ' + datePlus(start, idea.nights) : ''}
      </strong>
      <div className="mg-row">
        <button
          type="button"
          className="mg-btn"
          aria-pressed={mode === 'naver'}
          onClick={() => setMode('naver')}
        >
          <MapPin />
          {t('국내', 'Korea')}
        </button>
        <button
          type="button"
          className="mg-btn"
          aria-pressed={mode === 'osm'}
          onClick={() => setMode('osm')}
        >
          <Globe2 />
          {t('해외', 'Abroad')}
        </button>
      </div>
      <label>
        {t('여행지', 'Destination')}
        <input
          required
          maxLength={100}
          placeholder={
            mode === 'naver' ? t('강릉', 'Gangneung') : t('삿포로', 'Sapporo')
          }
          value={destination}
          onChange={(e) => setDestination(e.target.value)}
        />
      </label>
      <label>
        {t('열람 비밀번호 (선택)', 'Viewing password (optional)')}
        <input
          type="password"
          autoComplete="new-password"
          maxLength={100}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      <small>
        {t(
          '여행 이름·여행지·날짜·인원은 공개 목록에 올라가요. 비밀번호를 비우면 누구나 볼 수 있어요. 처음에는 세부 계획을 만든 기기에서만 편집할 수 있어요.',
          'The public list shows the title, destination, dates and group size. Without a password anyone can view the plan. Initially, only the device that creates the plan can edit it.',
        )}
      </small>
      <button
        className="mg-btn solid"
        disabled={
          busy || !destination.trim() || (!!password && !password.trim())
        }
      >
        {t('계획 만들고 열기', 'Create and open plan')}
        <ArrowRight />
      </button>
    </form>
  );
}

function PasswordField({
  label,
  value,
  onChange,
  required,
  newPassword,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  newPassword?: boolean;
}) {
  return (
    <label>
      {label}
      <input
        type="password"
        maxLength={100}
        autoComplete={newPassword ? 'new-password' : 'current-password'}
        {...{ value, required }}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

function GroupDirectory({ t }: { t: TextFn }) {
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [items, setItems] = useState<GroupEntry[]>([]);
  const [after, setAfter] = useState('');
  const [next, setNext] = useState('');
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(
    'loading',
  );
  useEffect(() => {
    const request = new AbortController();
    async function loadDirectory() {
      try {
        const response = await fetch(
          '/api/groups?' + new URLSearchParams({ q: search, after }),
          { signal: request.signal },
        );
        if (!response.ok) throw new Error();
        const data = await readJsonResponse<{
          items: GroupEntry[];
          next?: string;
        }>(response);
        if (request.signal.aborted) return;
        setItems(data.items);
        setNext(data.next || '');
        setStatus('ready');
      } catch {
        if (!request.signal.aborted) setStatus('error');
      }
    }
    void loadDirectory();
    return () => request.abort();
  }, [search, after, page]);
  return (
    <section className="mg-directory">
      <h2>{t('모임 목록', 'Groups')}</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setSearch(query.trim());
          setAfter('');
          setPage(page + 1);
          setStatus('loading');
        }}
      >
        <div className="mg-row">
          <input
            aria-label={t('모임 이름 검색', 'Search groups')}
            placeholder={t('모임 이름 검색', 'Search groups')}
            value={query}
            maxLength={48}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button className="mg-btn">{t('검색', 'Search')}</button>
        </div>
      </form>
      {status === 'error' && (
        <p>
          {t(
            '모임 목록을 불러오지 못했어요. 다시 검색해 주세요.',
            'Could not load groups. Try searching again.',
          )}
        </p>
      )}
      {status === 'loading' && <output>{t('불러오는 중…', 'Loading…')}</output>}
      {status === 'ready' && !items.length && (
        <p className="mg-blank">
          {t('표시할 모임이 없어요.', 'No groups found.')}
        </p>
      )}
      {status === 'ready' &&
        items.map((g) => (
          <div className="mg-recent" key={g.id}>
            <a href={'#' + g.id}>
              <Users />
              {g.name}
              {g.locked && (
                <LockKeyhole aria-label={t('보호된 모임', 'Protected group')} />
              )}
              <ArrowRight />
            </a>
          </div>
        ))}
      {status === 'ready' && (
        <div className="mg-row">
          {after && (
            <button
              className="mg-text"
              onClick={() => {
                setAfter('');
                setStatus('loading');
              }}
            >
              {t('처음으로', 'First page')}
            </button>
          )}
          {next && (
            <button
              className="mg-text"
              onClick={() => {
                setAfter(next);
                setStatus('loading');
              }}
            >
              {t('다음 모임', 'More groups')}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function GroupPasswords({
  group,
  t,
  send,
  busy,
  owner,
}: Pick<BoardProps, 'group' | 't' | 'send' | 'busy'> & { owner: boolean }) {
  const [current, setCurrent] = useState('');
  const [profile, setProfile] = useState('');
  const [password, setPassword] = useState('');
  return (
    <details className="mg-passwords">
      <summary>
        {group.profileProtected
          ? t('비밀번호 설정', 'Password settings')
          : t('내 별명 비밀번호 설정', 'Set my nickname password')}
      </summary>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            await send({
              action: 'profile-password',
              currentPassword: current,
              profilePassword: profile,
            })
          ) {
            setCurrent('');
            setProfile('');
          }
        }}
      >
        {group.profileProtected && (
          <PasswordField
            label={t('현재 별명 비밀번호', 'Current nickname password')}
            value={current}
            onChange={setCurrent}
            required
          />
        )}
        <PasswordField
          label={t('새 별명 비밀번호', 'New nickname password')}
          value={profile}
          onChange={setProfile}
          required
          newPassword
        />
        <button className="mg-btn" disabled={busy || !profile.trim()}>
          {t('별명 비밀번호 저장', 'Save nickname password')}
        </button>
      </form>
      {owner && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await send({ action: 'group-password', groupPassword: password })
            )
              setPassword('');
          }}
        >
          <PasswordField
            label={t('모임 비밀번호', 'Group password')}
            value={password}
            onChange={setPassword}
            required
            newPassword
          />
          <div className="mg-row">
            <button className="mg-btn" disabled={busy || !password.trim()}>
              {t('모임 비밀번호 저장', 'Save group password')}
            </button>
            {group.locked && (
              <button
                type="button"
                className="mg-btn"
                disabled={busy}
                onClick={() => {
                  if (
                    window.confirm(
                      t(
                        '모임 일정을 누구나 볼 수 있게 열까요?',
                        'Make group schedules visible to everyone?',
                      ),
                    )
                  )
                    void send({ action: 'group-password', groupPassword: '' });
                }}
              >
                {t('모임 잠금 해제', 'Remove group lock')}
              </button>
            )}
          </div>
        </form>
      )}
    </details>
  );
}

function TravelDateFields({
  allowedDays,
  blockedDays,
  setAllowedDays,
  setBlockedDays,
  t,
}: {
  allowedDays: string[];
  blockedDays: string[];
  setAllowedDays: (days: string[]) => void;
  setBlockedDays: (days: string[]) => void;
  t: TextFn;
}) {
  const [month, setMonth] = useState(koreaToday().slice(0, 7));
  const [mode, setMode] = useState<'allowed' | 'blocked'>('blocked');
  const first = koreaToday().slice(0, 7);
  const dates = monthDates(month);
  return (
    <details className="mg-trip-dates">
      <summary>
        {t('여행 가능·불가 날짜', 'Trip date restrictions')}{' '}
        {allowedDays.length + blockedDays.length > 0 &&
          '(' + (allowedDays.length + blockedDays.length) + ')'}
      </summary>
      <p className="mg-hint">
        {t(
          '가능 날짜를 찍으면 여행의 모든 날이 그 안에 들어가야 해요. 불가 날짜는 여행 기간에서 제외돼요.',
          'If you mark available dates, the whole trip must fit inside them. Blocked dates are always excluded.',
        )}
      </p>
      <div className="mg-row">
        <button
          type="button"
          className="mg-btn"
          aria-pressed={mode === 'allowed'}
          onClick={() => setMode('allowed')}
        >
          {t('가능 날짜', 'Available')} {allowedDays.length}
        </button>
        <button
          type="button"
          className="mg-btn"
          aria-pressed={mode === 'blocked'}
          onClick={() => setMode('blocked')}
        >
          {t('불가 날짜', 'Blocked')} {blockedDays.length}
        </button>
      </div>
      <div className="mg-row">
        <button
          type="button"
          className="mg-icon"
          aria-label={t('이전 달', 'Previous month')}
          disabled={month <= first}
          onClick={() => setMonth(monthPlus(month, -1))}
        >
          <ChevronLeft />
        </button>
        <strong>{month}</strong>
        <button
          type="button"
          className="mg-icon"
          aria-label={t('다음 달', 'Next month')}
          disabled={month >= monthPlus(first, 23)}
          onClick={() => setMonth(monthPlus(month, 1))}
        >
          <ChevronRight />
        </button>
      </div>
      <div className="mg-dates compact">
        {dates.map((day, index) => {
          const allowed = allowedDays.includes(day),
            blocked = blockedDays.includes(day);
          return (
            <button
              key={day}
              type="button"
              aria-label={day}
              aria-pressed={allowed || blocked}
              disabled={day < koreaToday()}
              className={allowed ? 'free' : blocked ? 'blocked' : ''}
              style={
                !index
                  ? { gridColumnStart: new Date(day).getUTCDay() + 1 }
                  : undefined
              }
              onClick={() => {
                if (mode === 'allowed') {
                  setAllowedDays(
                    allowed
                      ? allowedDays.filter((d) => d !== day)
                      : [...allowedDays, day].sort(),
                  );
                  if (blocked)
                    setBlockedDays(blockedDays.filter((d) => d !== day));
                } else {
                  setBlockedDays(
                    blocked
                      ? blockedDays.filter((d) => d !== day)
                      : [...blockedDays, day].sort(),
                  );
                  if (allowed)
                    setAllowedDays(allowedDays.filter((d) => d !== day));
                }
              }}
            >
              {Number(day.slice(-2))}
            </button>
          );
        })}
      </div>
      {(allowedDays.length > 0 || blockedDays.length > 0) && (
        <button
          type="button"
          className="mg-text"
          onClick={() => {
            setAllowedDays([]);
            setBlockedDays([]);
          }}
        >
          {t('날짜 제한 지우기', 'Clear date restrictions')}
        </button>
      )}
    </details>
  );
}
