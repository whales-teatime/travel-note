import {
  checkRateLimit,
  getDb,
  passwordHash,
  randomHex,
  rateLimitResponse,
  readJsonObject,
  sha256,
} from '@/lib/plan-store';
import {
  canStart,
  datePlus,
  invitePattern,
  koreaToday,
  monthDates,
  validMonth,
  type Group,
} from '@/lib/travel-groups';

type State = Omit<Group, 'me' | 'revision'> & { keys: Record<string, string> };
const respond = (value: object, status = 200) =>
  Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
const fail = (code: string, status = 400) => respond({ code }, status);
function label(value: unknown, max: number) {
  const clean = typeof value === 'string' ? value.normalize('NFC').trim() : '';
  return clean.length <= max &&
    !Array.from(clean).some((c) => c.charCodeAt(0) < 32)
    ? clean
    : '';
}

function view(state: State, revision: number, me?: string) {
  const { id, name, owner, members, ideas } = state;
  return { id, name, owner, members, ideas, revision, me } satisfies Group;
}

// The invite lives in a URL fragment and is sent only in the request body.
// No global directory of names, schedules or group links is published.
export async function POST(request: Request) {
  const parsed = await readJsonObject(request);
  if (!parsed.body) return fail('invalid', parsed.status);
  const { body } = parsed;
  const { action, id, token } = body;
  const quota = await checkRateLimit(
    request,
    action === 'read'
      ? 'plans-read'
      : action === 'create'
        ? 'plans-create'
        : 'group-write',
    action === 'read' ? 120 : action === 'create' ? 20 : 30,
  );
  if (!quota.allowed) return rateLimitResponse(quota.retryAfter);
  const db = getDb();
  if (!db) return fail('offline', 503);
  if (typeof token !== 'string' || !invitePattern.test(token))
    return fail('invalid');
  const key = await sha256(token);
  const name = label(body.name, 24);
  if (action === 'create') {
    const groupName = label(body.groupName, 48);
    if (!groupName || !name) return fail('invalid');
    const owner = randomHex(10);
    const state: State = {
      id: randomHex(),
      name: groupName,
      owner,
      keys: { [owner]: key },
      members: [{ id: owner, name, months: {} }],
      ideas: [],
    };
    await db
      .prepare('INSERT INTO travel_groups (id,state_json) VALUES (?,?)')
      .bind(state.id, JSON.stringify(state))
      .run();
    return respond({ group: view(state, 1, owner) }, 201);
  }
  if (typeof id !== 'string' || !invitePattern.test(id))
    return fail('missing', 404);
  const row = await db
    .prepare('SELECT state_json,revision FROM travel_groups WHERE id=?')
    .bind(id)
    .first<{ state_json: string; revision: number }>();
  if (!row) return fail('missing', 404);
  const state = JSON.parse(row.state_json) as State;
  const me = state.members.find((m) => state.keys[m.id] === key);
  const owner = me?.id === state.owner;
  const today = koreaToday();
  // Keep only the rolling calendar, including previously saved days this month.
  for (const member of state.members)
    for (const month of Object.keys(member.months)) {
      if (month < today.slice(0, 7)) delete member.months[month];
    }
  if (action === 'read') {
    const group = view(state, row.revision, me?.id);
    return respond({
      group: me ? group : { ...group, owner: '', members: [], ideas: [] },
    });
  }
  const conflict = () => respond({ code: 'changed' }, 409);
  if (action !== 'join' && !me) return fail('denied', 403);
  if (!owner && ['confirm', 'kick', 'delete'].includes(String(action)))
    return fail('denied', 403);
  if (
    ['confirm', 'edit', 'remove', 'kick'].includes(String(action)) &&
    row.revision !== body.revision
  )
    return conflict();
  let viewer = me?.id;
  let newPlan: ReturnType<typeof db.prepare> | undefined;
  let editToken: string | undefined;
  if (action === 'join') {
    if (me) return respond({ group: view(state, row.revision, me.id) });
    if (!name) return fail('invalid');
    if (state.members.some((m) => m.name.toLowerCase() === name.toLowerCase()))
      return fail('duplicate', 409);
    if (state.members.length >= 99) return fail('full');
    viewer = randomHex(10);
    state.keys[viewer] = key;
    state.members.push({ id: viewer, name, months: {} });
  } else if (action === 'month' && me) {
    const { month, days } = body;
    if (!validMonth(month, today) || !Array.isArray(days) || days.length > 31)
      return fail('invalid');
    const allowed = new Set(monthDates(month));
    if (!days.every((day) => allowed.has(day))) return fail('invalid');
    if (
      JSON.stringify(me.months[month] ?? null) !==
      JSON.stringify(body.previous ?? null)
    )
      return conflict();
    me.months[month] = [...new Set<string>(days)].sort();
  } else if (action === 'leave' && me && !owner) {
    state.members = state.members.filter((m) => m !== me);
    delete state.keys[me.id];
    viewer = undefined;
  } else if (action === 'kick' && owner) {
    const target = state.members.find((m) => m.id === body.member);
    if (!target || target === me) return fail('invalid');
    state.members = state.members.filter((m) => m !== target);
    delete state.keys[target.id];
  } else if (action === 'delete' && owner) {
    if (body.revision !== row.revision) return conflict();
    const deleted = await db
      .prepare('DELETE FROM travel_groups WHERE id=? AND revision=?')
      .bind(id, row.revision)
      .run();
    return deleted.meta.changes ? respond({ deleted: true }) : conflict();
  } else if ((action === 'idea' || action === 'edit') && me) {
    const title = label(body.title, 60),
      nights = body.nights;
    if (
      !title ||
      typeof nights !== 'number' ||
      !Number.isInteger(nights) ||
      nights < 0 ||
      nights > 30
    )
      return fail('invalid');
    if (action === 'edit') {
      const idea = state.ideas.find((i) => i.id === body.idea);
      if (!idea || idea.planId || (!owner && idea.author !== me.id))
        return fail('denied', 403);
      idea.title = title;
      idea.nights = nights;
    } else {
      if (state.ideas.length >= 100) return fail('full');
      state.ideas.unshift({ id: randomHex(10), title, nights, author: me.id });
    }
  } else {
    if (action !== 'remove' && action !== 'confirm') return fail('invalid');
    const idea = state.ideas.find((item) => item.id === body.idea);
    if (!idea || idea.planId) return conflict();
    if (action === 'remove' && (owner || me?.id === idea.author)) {
      state.ideas = state.ideas.filter((item) => item !== idea);
    } else if (action === 'confirm' && owner) {
      const { start, mode } = body;
      const destination = label(body.destination, 100);
      if (
        !destination ||
        typeof start !== 'string' ||
        (mode !== 'naver' && mode !== 'osm') ||
        !canStart(state.members, start, idea.nights, today)
      )
        return fail('dates');
      if (body.password !== undefined && typeof body.password !== 'string')
        return fail('invalid');
      const password =
        typeof body.password === 'string' ? body.password.trim() : '';
      if (password.length > 100 || (body.password && !password))
        return fail('invalid');
      const salt = password ? randomHex(16) : null;
      const hash = salt ? await passwordHash(password, salt, 'pbkdf2') : null;
      const now = new Date().toISOString();
      idea.planId = 'plan_' + Date.now().toString(36) + '_' + randomHex(5);
      idea.start = start;
      editToken = randomHex(28);
      // Conditional insert and group update run in one D1 transaction. A stale
      // confirmation cannot create an orphan plan, even with two simultaneous taps.
      newPlan = db
        .prepare(`INSERT INTO plans (id,title,destination,start_date,end_date,people,map_provider,edit_policy,stops_json,edit_token_hash,password_hash,password_salt,password_algo,created_at,updated_at)
        SELECT ?,?,?,?,?,?,?,'owner','[]',?,?,?,?,?,? FROM travel_groups WHERE id=? AND revision=?`)
        .bind(
          idea.planId,
          idea.title,
          destination,
          start,
          datePlus(start, idea.nights),
          state.members.length,
          mode,
          await sha256(editToken),
          hash,
          salt,
          salt ? 'pbkdf2' : 'sha256',
          now,
          now,
          id,
          row.revision,
        );
    } else return fail('denied', 403);
  }
  const json = JSON.stringify(state);
  if (new TextEncoder().encode(json).length > 600000) return fail('full');
  const update = db
    .prepare(
      'UPDATE travel_groups SET state_json=?,revision=revision+1 WHERE id=? AND revision=?',
    )
    .bind(json, id, row.revision);
  const result = newPlan
    ? (await db.batch([newPlan, update]))[1]
    : await update.run();
  if (!result.meta.changes) return conflict();
  return viewer
    ? respond({ group: view(state, row.revision + 1, viewer), editToken })
    : respond({ left: true });
}
