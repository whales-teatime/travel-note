'use client';

import { useEffect, useEffectEvent, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CalendarCheck2,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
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
  canStart,
  datePlus,
  invitePattern,
  koreaToday,
  monthDates,
  monthPlus,
  type Group,
  type Idea,
} from '@/lib/travel-groups';
import './groups.css';

type Entry = { id: string; name: string };
type Result = {
  group?: Group;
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
    invalid: t('입력한 내용을 다시 확인해 주세요.', 'Check your entries.'),
  };
}

export default function GroupsPage() {
  const { language } = useLanguage();
  const t: TextFn = (ko, en) => tr(language, ko, en);
  const [groups, setGroups] = useState<Entry[]>([]);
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
  const inFlight = useRef(false);

  function remember(id: string, entry?: Entry) {
    const rest = recent().filter((g) => g.id !== id);
    const next = entry ? [entry, ...rest] : rest;
    localStorage.setItem(historyKey, JSON.stringify(next));
    setGroups(next);
  }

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
          revision: group?.revision,
        }),
      });
      const result = await readJsonResponse<Result>(response);
      if (request !== seq.current) return;
      if (!response.ok) {
        setProblem(result.code || 'offline');
        if (result.code === 'missing' && active) remember(active);
        if (response.status === 429)
          setError(t('잠시 후 다시 시도해 주세요.', 'Try again in a moment.'));
        return;
      }
      const next = result.group;
      if ((result.deleted || data.action === 'leave') && active) {
        remember(active);
        localStorage.removeItem(memberKey(active));
        window.location.assign('/groups');
        return;
      }
      if (!next) throw new Error();
      if (next.me) {
        localStorage.setItem(memberKey(next.id), token.current);
        remember(next.id, { id: next.id, name: next.name });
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
      setGroup(next);
      if (data.action === 'month')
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
      seq.current++;
      inFlight.current = false;
      setBusy(false);
      setProblem('');
      setError('');
      setNotice('');
      const hash = window.location.hash.slice(1);
      setGroup(undefined);
      setGroups(recent());
      const id = invitePattern.test(hash) ? hash : '';
      setActive(id);
      if (hash && !id) setProblem('missing');
      try {
        token.current = (id && localStorage.getItem(memberKey(id))) || newKey();
        localStorage.setItem(historyKey, JSON.stringify(recent()));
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
    const url = window.location.origin + '/groups#' + active;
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
              ? t('내 모임', 'My groups')
              : t('여행을 떠나요', 'Let’s Travel')}
          </a>
          <span>
            <CalendarCheck2 />
            {t('일정 맞추기', 'Find a date')}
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
        {active === null || (active && !group && !message) ? (
          <output>{t('달력을 펼치는 중…', 'Opening calendar…')}</output>
        ) : !active ? (
          <div className="mg-index">
            <section>
              <div className="mg-banner">
                <h1>{t('우리, 언제 떠날까?', 'When can we go?')}</h1>
                <p>
                  {t(
                    '모임마다 달력 하나, 떠나고 싶은 여행은 여러 개.',
                    'One calendar for all your trip ideas.',
                  )}
                </p>
              </div>
              <div className="mg-row">
                <h2>
                  {t('내 모임', 'My groups')} <em>{groups.length}</em>
                </h2>
                <small>
                  {t('이 브라우저에서 참여한 모임', 'Joined in this browser')}
                </small>
              </div>
              {groups.map((g) => (
                <div className="mg-recent" key={g.id}>
                  <a href={'#' + g.id}>
                    <Users />
                    {g.name}
                    <ArrowRight />
                  </a>
                  <button
                    className="mg-icon"
                    aria-label={
                      g.name + t(' 목록에서 숨기기', ' Hide from list')
                    }
                    onClick={() => {
                      if (
                        window.confirm(
                          t(
                            '목록에서만 숨길까요? 다시 열려면 초대 링크가 필요해요.',
                            'Hide this group? Save the invite link first.',
                          ),
                        )
                      )
                        remember(g.id);
                    }}
                  >
                    <X />
                  </button>
                </div>
              ))}
              {!groups.length && (
                <p className="mg-blank">
                  {t(
                    '모임을 만들거나 초대 링크로 참여하면 여기에 보여요.',
                    'Create a group or join via an invite link to see it here.',
                  )}
                </p>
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
                  void send({ action: 'create', groupName, name });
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
                <button
                  disabled={busy || !name.trim() || !groupName.trim()}
                  className="mg-btn solid"
                >
                  <Plus />
                  {t('모임 만들기', 'Create group')}
                </button>
              </form>
              <p className="mg-hint">
                {t(
                  '초대 링크를 받은 사람은 참여해서 별명과 안 되는 날을 볼 수 있어요. 이 브라우저의 저장 정보를 지우면 내 권한도 사라져요.',
                  'Anyone with the link can join and see names and blocked dates. Clearing browser data removes your access rights.',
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
        ) : group && !group.me ? (
          <section className="mg-card mg-join">
            <h1>{group.name}</h1>
            <p>
              {t(
                '초대 링크로 참여한 사람에게 내 별명과 안 되는 날이 보여요. 참여한 브라우저에서 수정할 수 있어요.',
                'Anyone who joins with this link can see your nickname and busy days. Use this browser to edit them.',
              )}
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void send({ action: 'join', name });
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
              <button className="mg-btn solid" disabled={busy || !name.trim()}>
                {t('모임 참여하기', 'Join group')}
                <ArrowRight />
              </button>
            </form>
          </section>
        ) : group ? (
          <Board
            key={group.id}
            group={group}
            t={t}
            send={send}
            busy={busy}
            en={language === 'en'}
          />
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
};
function Board({ group, t, send, busy, en }: BoardProps) {
  const today = koreaToday(),
    first = today.slice(0, 7);
  const [month, setMonth] = useState(first);
  const [draft, setDraft] = useState<string[] | null>(null);
  const [selected, setSelected] = useState('');
  const [start, setStart] = useState('');
  const formAnchor = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (start) formAnchor.current?.scrollIntoView({ block: 'nearest' });
  }, [start]);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Idea>();
  const [inspected, setInspected] = useState('');
  const [showAll, setShowAll] = useState(false);
  const me = group.members.find((m) => m.id === group.me)!;
  const owner = group.owner === me.id;
  const saved = me.months[month];
  const mine = draft ?? saved ?? [];
  const dates = monthDates(month);
  const idea =
    group.ideas.find((i) => i.id === selected && !i.planId) ??
    group.ideas.find((i) => !i.planId);
  const answered = group.members.filter((m) => m.months[month]).length;
  const pending = group.members.length - answered;
  const choices =
    idea && !pending
      ? dates.filter((d) => canStart(group.members, d, idea.nights, today))
      : [];
  const nextMissing =
    idea &&
    idea.nights > 0 &&
    group.members.some((m) => !m.months[monthPlus(month, 1)]);
  const blocked = (day: string) =>
    group.members.filter((m) =>
      (m === me ? mine : m.months[month])?.includes(day),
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
  function change(offset: number) {
    if (
      draft &&
      !window.confirm(
        t(
          '저장하지 않은 날짜 선택을 지우고 이동할까요?',
          'Discard unsaved dates and change months?',
        ),
      )
    )
      return;
    setMonth(monthPlus(month, offset));
    setDraft(null);
    setStart('');
    setInspected('');
    setShowAll(false);
  }
  async function saveMonth() {
    if (
      await send({
        action: 'month',
        month,
        days: mine,
        previous: saved ?? null,
      })
    )
      setDraft(null);
  }
  const calendar = (
    <section className="mg-card mg-calendar">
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
      <p className="mg-instruction">
        {t(
          '내가 안 되는 날을 눌러 주세요. 한 번 더 누르면 취소돼요.',
          'Tap the days you can’t make it. Tap again to undo.',
        )}
      </p>
      <div className="mg-dates">
        {(en
          ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
          : Array.from('일월화수목금토')
        ).map((d) => (
          <b key={d}>{d}</b>
        ))}
        {dates.map((day, index) => {
          const people = blocked(day),
            picked = mine.includes(day);
          const unavailable = people.map((m) => m.name).join(', ');
          const possible = !draft && !pending && !people.length && day >= today;
          const highlight =
            start &&
            idea &&
            day >= start &&
            day <= datePlus(start, idea.nights);
          return (
            <button
              key={day}
              disabled={busy || day < today}
              aria-pressed={picked}
              aria-label={
                format(day) + (unavailable ? ' · ' + unavailable : '')
              }
              title={unavailable || format(day)}
              style={
                !index
                  ? { gridColumnStart: new Date(day).getUTCDay() + 1 }
                  : undefined
              }
              className={[
                picked ? 'mine' : '',
                people.length ? 'blocked' : '',
                possible ? 'free' : '',
                highlight ? 'range' : '',
                day === today ? 'today' : '',
              ].join(' ')}
              onClick={() => {
                setStart('');
                setInspected(day);
                setDraft(
                  picked
                    ? mine.filter((v) => v !== day)
                    : [...mine, day].sort(),
                );
              }}
            >
              {Number(day.slice(-2))}
              <span>
                {people.length ? (
                  <>
                    {picked && <X />}
                    {people.length}
                    {t('명', '')}
                  </>
                ) : possible ? (
                  <Check />
                ) : null}
              </span>
            </button>
          );
        })}
      </div>
      <div className="mg-key">
        <span>{t('내가 안 돼요', 'I’m busy')}</span>
        <span>{t('다른 멤버가 안 돼요', 'Others busy')}</span>
        <span>{t('모두 가능', 'All free')}</span>
      </div>
      {inspected && (
        <small>
          {format(inspected)} ·{' '}
          {blocked(inspected)
            .map((m) => m.name)
            .join(', ') || t('불가 표시 없음', 'No conflicts')}
        </small>
      )}
      <div className="mg-actions">
        <small>
          {draft
            ? t('저장 전', 'Unsaved')
            : saved
              ? t('이번 달 응답 완료', 'Month saved')
              : t(
                  '모두 가능해도 저장해 주세요.',
                  'Save even if all days work.',
                )}
        </small>
        {draft && (
          <button
            className="mg-text"
            onClick={() => {
              setDraft(null);
              setInspected('');
            }}
            disabled={busy}
          >
            {t('되돌리기', 'Undo')}
          </button>
        )}
        <button
          className="mg-btn solid"
          disabled={busy || (!draft && !!saved)}
          onClick={saveMonth}
        >
          <Check />
          {saved && !draft
            ? t('저장됨', 'Saved')
            : mine.length
              ? t(
                  '안 되는 날 ' + mine.length + '일 저장',
                  'Save ' + mine.length + ' busy days',
                )
              : t('이번 달 모두 가능', 'Free all month')}
        </button>
      </div>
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
        {group.members.map((m) => (
          <div key={m.id} className="mg-person">
            <strong>
              {m.name}
              {m.id === me.id && t(' (나)', ' (me)')}
              {m.id === group.owner && <em>{t('모임장', 'Host')}</em>}
            </strong>
            <span className={m.months[month] ? '' : 'pending'}>
              {!m.months[month]
                ? t('미응답', 'Waiting')
                : !m.months[month].length
                  ? t('모두 가능', 'All free')
                  : t('불가 ', 'Busy ') +
                    m.months[month].map((d) => Number(d.slice(-2))).join(', ') +
                    t('일', '')}
            </span>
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
      <div className="mg-board">
        {calendar}
        <aside>
          <section className="mg-card mg-ideas">
            <div className="mg-row">
              <h2>{t('모임 여행', 'Group trips')}</h2>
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
                  setShowAll(false);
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
              .sort((a, b) => Number(!!a.planId) - Number(!!b.planId))
              .map((i) => (
                <div
                  className={'mg-idea ' + (idea === i ? 'active' : '')}
                  key={i.id}
                >
                  {i.planId && i.start ? (
                    <a href={'/plan/' + i.planId}>
                      <span>
                        <strong>{i.title}</strong>
                        <small>
                          {format(i.start)}
                          {i.nights > 0
                            ? ' – ' + format(datePlus(i.start, i.nights))
                            : ''}
                        </small>
                      </span>
                      <ArrowRight />
                    </a>
                  ) : (
                    <>
                      <button
                        className="mg-select"
                        aria-pressed={idea === i}
                        onClick={() => {
                          setSelected(i.id);
                          setStart('');
                          setShowAll(false);
                        }}
                      >
                        <span>
                          <strong>{i.title}</strong>
                          <small>{t('날짜 미정', 'Dates open')}</small>
                        </span>
                        <em>{duration(i.nights, t)}</em>
                      </button>
                      {(owner || i.author === me.id) && (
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
              <h2>{t('가능한 출발일', 'Possible departures')}</h2>
              <p className="mg-hint">
                {idea.title} · {duration(idea.nights, t)}
              </p>
              {draft ? (
                <p>
                  {t(
                    '내 일정을 저장하면 다시 계산해요.',
                    'Save your dates to update suggestions.',
                  )}
                </p>
              ) : pending ? (
                <p>
                  {t(
                    '아직 ' + pending + '명이 이번 달 일정을 안 남겼어요.',
                    pending + ' more responses needed for this month.',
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
                  <div className="mg-options">
                    {choices.slice(0, showAll ? undefined : 4).map((day) => (
                      <button
                        key={day}
                        aria-pressed={start === day}
                        onClick={() => setStart(start === day ? '' : day)}
                      >
                        {format(day)}
                        {idea.nights > 0
                          ? ' – ' + format(datePlus(day, idea.nights))
                          : ''}
                        {start === day ? <Check /> : <ChevronRight />}
                      </button>
                    ))}
                  </div>
                  {choices.length > 4 && (
                    <button
                      className="mg-text"
                      onClick={() => setShowAll(!showAll)}
                    >
                      {showAll
                        ? t('접기', 'Show less')
                        : t(
                            '출발일 ' + choices.length + '개 모두 보기',
                            'All ' + choices.length + ' departures',
                          )}
                    </button>
                  )}
                  {nextMissing && (
                    <small>
                      {t(
                        '다음 달로 넘어가는 여행은 다음 달 응답까지 필요해요.',
                        'Trips that cross months need responses for both.',
                      )}
                    </small>
                  )}
                  <div ref={formAnchor}>
                    {start &&
                      choices.includes(start) &&
                      (owner ? (
                        <ConfirmForm
                          key={idea.id + start}
                          {...{ idea, start, t, send, busy }}
                        />
                      ) : (
                        <p>
                          {t(
                            '모임장이 날짜를 확정하면 여기에서 계획을 열 수 있어요.',
                            'The host can confirm this date and open the plan here.',
                          )}
                        </p>
                      ))}
                  </div>
                </>
              )}
            </section>
          )}
        </aside>
      </div>
      <div className="mg-end">
        <small>
          {t(
            '초대 링크와 이 브라우저의 저장 정보를 보관해 주세요.',
            'Keep your invite link and browser data.',
          )}
        </small>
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
    </>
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
  const [nights, setNights] = useState(editing?.nights ?? 1);
  return (
    <form
      className="mg-subform"
      onSubmit={async (e) => {
        e.preventDefault();
        const result = await send({
          action: editing ? 'edit' : 'idea',
          idea: editing?.id,
          title,
          nights,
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
          action: 'confirm',
          idea: idea.id,
          start,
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
          '여행 이름·여행지·날짜·인원은 공개 목록에 올라가요. 비밀번호를 비우면 누구나 볼 수 있어요. 편집은 모임장만 가능해요.',
          'The public list shows the title, destination, dates and group size. Without a password anyone can view the plan. Only the host can edit initially.',
        )}
      </small>
      <button
        className="mg-btn solid"
        disabled={
          busy || !destination.trim() || (!!password && !password.trim())
        }
      >
        {t('날짜 확정하고 계획 만들기', 'Confirm and create plan')}
        <ArrowRight />
      </button>
    </form>
  );
}
