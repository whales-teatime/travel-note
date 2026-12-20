import {
  checkRateLimit,
  getDb,
  getGroupPasswordKey,
  isAdminRequest,
  passwordHash,
  randomHex,
  rateLimitResponse,
  readJsonObject,
  sha256,
} from '@/lib/plan-store';
import {
  maxTripMemo,
  canManageTrips,
  assignAvatars,
  avatarCount,
  canStart,
  MAX_BUSY_DAYS,
  type AvailabilityChange,
  datePlus,
  invitePattern,
  koreaToday,
  monthDates,
  validMonth,
  type Group,
} from '@/lib/travel-groups';

type Password = { hash: string; salt: string; sealed?: string };
type State = Pick<Group, 'id' | 'name' | 'owner' | 'members' | 'ideas'> & {
  keys: Record<string, string | string[]>;
  profiles?: Record<string, Password>;
  password?: Password;
};
type Row = {
  id: string;
  public_id: string;
  state_json: string;
  revision: number;
  locked: number;
};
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

function passwordValue(value: unknown) {
  return typeof value === 'string' && value.length <= 100 ? value.trim() : '';
}

function travelDates(value: unknown) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 120) return null;
  if (
    !value.every(
      (day) =>
        typeof day === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(day) &&
        /^\d{4}-(0[1-9]|1[0-2])-/.test(day) &&
        monthDates(day.slice(0, 7)).includes(day),
    )
  )
    return null;
  return [...new Set<string>(value)].sort();
}

async function passwordEncryptionKey() {
  const secret = getGroupPasswordKey();
  if (!secret || !/^[0-9a-f]{64}$/.test(secret)) return undefined;
  const bytes = Uint8Array.from(secret.match(/../g) ?? [], (value) =>
    parseInt(value, 16),
  );
  return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, [
    'encrypt',
    'decrypt',
  ]);
}

async function sealPassword(value: string, context: string) {
  const key = await passwordEncryptionKey();
  if (!key) return undefined;
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const encoder = new TextEncoder();
  const encrypted = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce, additionalData: encoder.encode(context) },
      key,
      encoder.encode(value),
    ),
  );
  return btoa(String.fromCharCode(...nonce, ...encrypted));
}

async function visiblePassword(saved: Password | undefined, context: string) {
  if (!saved?.sealed) return undefined;
  try {
    const key = await passwordEncryptionKey();
    if (!key) return undefined;
    const bytes = Uint8Array.from(atob(saved.sealed), (chr) =>
      chr.charCodeAt(0),
    );
    const decrypted = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: bytes.slice(0, 12),
        additionalData: new TextEncoder().encode(context),
      },
      key,
      bytes.slice(12),
    );
    return new TextDecoder().decode(decrypted);
  } catch {
    return undefined;
  }
}

async function makePassword(value: string, context: string): Promise<Password> {
  const salt = randomHex(16);
  const [hash, sealed] = await Promise.all([
    passwordHash(value, salt),
    sealPassword(value, context),
  ]);
  return { salt, hash, sealed };
}

async function matchesPassword(value: unknown, saved?: Password) {
  const password = passwordValue(value);
  return !!(
    password &&
    saved &&
    (await passwordHash(password, saved.salt)) === saved.hash
  );
}

async function view(
  state: State,
  row: Pick<Row, 'public_id' | 'locked' | 'revision'>,
  me?: string,
): Promise<Group> {
  const [groupPassword, profilePassword] = await Promise.all([
    visiblePassword(state.password, state.id + ':group'),
    me ? visiblePassword(state.profiles?.[me], state.id + ':' + me) : undefined,
  ]);
  return {
    id: row.public_id,
    name: state.name,
    owner: state.owner,
    members: state.members,
    ideas: state.ideas,
    revision: row.revision,
    locked: !!row.locked,
    groupPasswordSet: !!state.password,
    groupPassword,
    profilePassword,
    me,
    ...(me
      ? { invite: state.id, profileProtected: !!state.profiles?.[me] }
      : {}),
  };
}

export async function GET(request: Request) {
  const quota = await checkRateLimit(request, 'plans-read', 120);
  if (!quota.allowed) return rateLimitResponse(quota.retryAfter);
  const db = getDb();
  if (!db) return fail('offline', 503);
  const params = new URL(request.url).searchParams;
  const search = (params.get('q') || '').trim().slice(0, 48);
  const after = params.get('after') || '';
  if (after && !invitePattern.test(after)) return fail('invalid');
  const { results } = await db
    .prepare(
      'SELECT public_id AS id,name,locked FROM travel_groups WHERE public_id > ? AND instr(lower(name),lower(?)) > 0 ORDER BY public_id LIMIT 31',
    )
    .bind(after, search)
    .all<{ id: string; name: string; locked: number }>();
  const items = results
    .slice(0, 30)
    .map((row) => ({ ...row, locked: !!row.locked }));
  return respond({
    items,
    next: results.length > 30 ? items.at(-1)?.id : undefined,
  });
}

export async function POST(request: Request) {
  const parsed = await readJsonObject(request);
  if (!parsed.body) return fail('invalid', parsed.status);
  const { body } = parsed;
  const { action, id, token } = body;
  const authAttempt = action === 'login' || action === 'unlock';
  const scope = authAttempt
    ? 'group-auth'
    : action === 'read'
      ? 'plans-read'
      : action === 'create'
        ? 'plans-create'
        : 'group-write';
  const quota = await checkRateLimit(
    request,
    scope,
    authAttempt ? 5 : action === 'read' ? 120 : action === 'create' ? 20 : 30,
  );
  if (!quota.allowed) return rateLimitResponse(quota.retryAfter);
  const db = getDb();
  if (!db) return fail('offline', 503);
  if (typeof token !== 'string' || !invitePattern.test(token))
    return fail('invalid');
  const key = await sha256(token);
  const name = label(body.name, 24);
  const profilePassword = passwordValue(body.profilePassword);
  const groupPassword = passwordValue(body.groupPassword);
  if (action === 'create') {
    const groupName = label(body.groupName, 48);
    if (
      !groupName ||
      !name ||
      !profilePassword ||
      (body.groupPassword && !groupPassword)
    )
      return fail('invalid');
    const owner = randomHex(10);
    const publicId = randomHex();
    const inviteId = randomHex();
    const state: State = {
      id: inviteId,
      name: groupName,
      owner,
      keys: { [owner]: key },
      profiles: {
        [owner]: await makePassword(profilePassword, inviteId + ':' + owner),
      },
      members: [{ id: owner, name, months: {} }],
      ideas: [],
    };
    assignAvatars(state.members);
    if (groupPassword)
      state.password = await makePassword(groupPassword, state.id + ':group');
    const locked = state.password ? 1 : 0;
    await db
      .prepare(
        'INSERT INTO travel_groups (id,state_json,public_id,name,locked) VALUES (?,?,?,?,?)',
      )
      .bind(state.id, JSON.stringify(state), publicId, groupName, locked)
      .run();
    return respond(
      {
        group: await view(
          state,
          { public_id: publicId, locked, revision: 1 },
          owner,
        ),
      },
      201,
    );
  }
  if (typeof id !== 'string' || !invitePattern.test(id))
    return fail('missing', 404);
  const row = await db
    .prepare(
      'SELECT id,public_id,state_json,revision,locked FROM travel_groups WHERE public_id=? OR id=?',
    )
    .bind(id, id)
    .first<Row>();
  if (!row) return fail('missing', 404);
  const state = JSON.parse(row.state_json) as State;
  const me = state.members.find((member) => {
    const saved = state.keys[member.id];
    return Array.isArray(saved) ? saved.includes(key) : saved === key;
  });
  assignAvatars(state.members);
  const owner = me?.id === state.owner;
  const manager = canManageTrips(state.owner, me);
  const invited = id === row.id || body.invite === row.id;

  const today = koreaToday();
  // Keep only the rolling calendar, including previously saved days this month.
  for (const member of state.members)
    for (const month of Object.keys(member.months)) {
      if (month < today.slice(0, 7)) {
        for (const day of member.months[month]) delete member.reasons?.[day];
        delete member.months[month];
      }
    }
  const conflict = () => fail('changed', 409);
  // Only explicit unlock attempts run PBKDF2. A successful unlock issues a
  // proof kept in browser memory for subsequent reads, joins and logins.
  let accessProof: string | undefined;
  const proof = state.password
    ? await sha256('group-view:' + row.id + ':' + state.password.hash)
    : undefined;
  if (action === 'unlock') {
    if (!(await matchesPassword(groupPassword, state.password)))
      return fail('group-password', 401);
    accessProof = proof;
    if (state.password && !state.password.sealed) {
      const sealed = await sealPassword(groupPassword, state.id + ':group');
      if (sealed) {
        state.password.sealed = sealed;
        const saved = await db
          .prepare(
            'UPDATE travel_groups SET state_json=?,revision=revision+1 WHERE id=? AND revision=?',
          )
          .bind(JSON.stringify(state), row.id, row.revision)
          .run();
        if (!saved.meta.changes) return conflict();
        row.revision++;
      }
    }
  }
  const readable =
    me ||
    !row.locked ||
    invited ||
    accessProof ||
    (proof && body.accessProof === proof);
  // A signed admin session grants a read-only preview, never membership or a reusable proof.
  if (action === 'read' && !readable && (await isAdminRequest(request))) {
    const group: Group = {
      id: row.public_id,
      name: state.name,
      owner: state.owner,
      members: state.members,
      ideas: state.ideas,
      revision: row.revision,
      locked: true,
      adminPreview: true,
    };
    return respond({ group });
  }
  if (action === 'read' || action === 'unlock') {
    return readable
      ? respond({ group: await view(state, row, me?.id), accessProof })
      : respond({
          locked: {
            id: row.public_id,
            name: state.name,
            legacy: !state.password,
          },
        });
  }
  if (['join', 'login'].includes(String(action))) {
    if (!readable) return fail('group-password', 401);
  } else if (!me) return fail('denied', 403);
  if (
    ['confirm', 'unconfirm', 'build-plan'].includes(String(action)) &&
    !manager
  )
    return fail('denied', 403);
  if (
    !owner &&
    ['set-confirm-permission', 'kick', 'delete', 'group-password'].includes(
      String(action),
    )
  )
    return fail('denied', 403);
  if (
    [
      'set-confirm-permission',
      'confirm',
      'build-plan',
      'unconfirm',
      'edit',
      'remove',
      'kick',
      'group-password',
      'profile-password',
      'avatar',
      'trip-memo',
    ].includes(String(action)) &&
    row.revision !== body.revision
  )
    return conflict();
  const memo = body.memo;
  if (
    (action === 'trip-memo' ||
      (['idea', 'edit'].includes(String(action)) && memo !== undefined)) &&
    (typeof memo !== 'string' || memo.length > maxTripMemo)
  )
    return fail('invalid');
  const memoText =
    typeof memo === 'string' ? memo.trim() || undefined : undefined;
  let viewer = me?.id;
  let newPlan: ReturnType<typeof db.prepare> | undefined;
  let editToken: string | undefined;
  let memberToken: string | undefined;
  if (action === 'login') {
    const member = state.members.find((entry) => entry.id === body.member);
    if (!member || !state.profiles?.[member.id])
      return fail('legacy-profile', 401);
    if (!(await matchesPassword(profilePassword, state.profiles[member.id])))
      return fail('profile-password', 401);
    const profile = state.profiles[member.id];
    profile.sealed ??= await sealPassword(
      profilePassword,
      state.id + ':' + member.id,
    );
    viewer = member.id;
    memberToken = randomHex();
    const newKey = await sha256(memberToken);
    const previous = state.keys[member.id];
    state.keys[member.id] = [
      ...(Array.isArray(previous) ? previous : [previous]).slice(-11),
      newKey,
    ];
  } else if (action === 'profile-password' && me) {
    if (!profilePassword) return fail('invalid');
    const previous = state.profiles?.[me.id];
    if (previous && !(await matchesPassword(body.currentPassword, previous)))
      return fail('profile-password', 401);
    (state.profiles ??= {})[me.id] = await makePassword(
      profilePassword,
      state.id + ':' + me.id,
    );
    // Keep only the current browser session after a password change.
    state.keys[me.id] = key;
  } else if (action === 'group-password') {
    if (
      typeof body.groupPassword !== 'string' ||
      (body.groupPassword && !groupPassword)
    )
      return fail('invalid');
    if (groupPassword)
      state.password = await makePassword(groupPassword, state.id + ':group');
    else delete state.password;
    row.locked = state.password ? 1 : 0;
  } else if (action === 'join') {
    if (me) return respond({ group: await view(state, row, me.id) });
    if (!name || !profilePassword) return fail('invalid');
    if (state.members.some((m) => m.name.toLowerCase() === name.toLowerCase()))
      return fail('duplicate', 409);
    if (state.members.length >= 99) return fail('full');
    viewer = randomHex(10);
    state.keys[viewer] = key;
    (state.profiles ??= {})[viewer] = await makePassword(
      profilePassword,
      state.id + ':' + viewer,
    );
    state.members.push({ id: viewer, name, months: {} });
    assignAvatars(state.members);
  } else if (action === 'avatar' && me) {
    const avatar = body.avatar;
    if (
      typeof avatar !== 'number' ||
      !Number.isInteger(avatar) ||
      avatar < 0 ||
      avatar >= avatarCount
    )
      return fail('invalid');
    me.avatar = avatar;
  } else if (action === 'availability' && me) {
    const changes = body.changes as AvailabilityChange[] | undefined;
    if (
      !Array.isArray(changes) ||
      !changes.length ||
      changes.length > MAX_BUSY_DAYS
    )
      return fail('invalid');
    const seen = new Set<string>();
    const savedReasons = (me.reasons ??= {});
    for (const change of changes) {
      if (
        !change ||
        typeof change.day !== 'string' ||
        change.day < today ||
        !validMonth(change.day.slice(0, 7), today) ||
        !monthDates(change.day.slice(0, 7)).includes(change.day) ||
        seen.has(change.day) ||
        typeof change.busy !== 'boolean' ||
        typeof change.reason !== 'string' ||
        change.reason.length > 120 ||
        typeof change.previousBusy !== 'boolean' ||
        typeof change.previousReason !== 'string'
      )
        return fail('invalid');
      seen.add(change.day);
      const month = change.day.slice(0, 7);
      const days = me.months[month] ?? [];
      if (
        days.includes(change.day) !== change.previousBusy ||
        (savedReasons[change.day] ?? '') !== change.previousReason
      )
        return conflict();
      const remaining = days.filter((day) => day !== change.day);
      me.months[month] = change.busy
        ? [...remaining, change.day].sort()
        : remaining;
      const reason = change.busy ? change.reason.trim() : '';
      if (reason) savedReasons[change.day] = reason;
      else delete savedReasons[change.day];
    }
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
    const savedReasons = (me.reasons ??= {});
    const notes = body.reasons;
    if (
      notes !== undefined &&
      (!notes || typeof notes !== 'object' || Array.isArray(notes))
    )
      return fail('invalid');
    const submitted = Object.entries(notes || {});
    if (
      submitted.length > 31 ||
      submitted.some(
        ([day, value]) =>
          !days.includes(day) ||
          typeof value !== 'string' ||
          value.length > 120,
      )
    )
      return fail('invalid');
    const previousReasons = Object.fromEntries(
      (me.months[month] ?? [])
        .filter((day) => savedReasons[day])
        .map((day) => [day, savedReasons[day]]),
    );
    if (
      JSON.stringify(previousReasons) !==
      JSON.stringify(body.previousReasons ?? {})
    )
      return conflict();
    for (const day of me.months[month] ?? []) delete savedReasons[day];
    for (const [day, value] of submitted) {
      const reason = String(value).trim();
      if (reason) savedReasons[day] = reason;
    }
    me.months[month] = [...new Set<string>(days)].sort();
  } else if (action === 'leave' && me && !owner) {
    state.members = state.members.filter((m) => m !== me);
    delete state.keys[me.id];
    delete state.profiles?.[me.id];
    viewer = undefined;
  } else if (action === 'set-confirm-permission' && owner) {
    const target = state.members.find((m) => m.id === body.member);
    if (!target || target === me || typeof body.enabled !== 'boolean')
      return fail('invalid');
    target.canConfirmDates = body.enabled;
  } else if (action === 'kick' && owner) {
    const target = state.members.find((m) => m.id === body.member);
    if (!target || target === me) return fail('invalid');
    state.members = state.members.filter((m) => m !== target);
    delete state.keys[target.id];
    delete state.profiles?.[target.id];
  } else if (action === 'delete' && owner) {
    if (body.revision !== row.revision) return conflict();
    const deleted = await db
      .prepare('DELETE FROM travel_groups WHERE id=? AND revision=?')
      .bind(row.id, row.revision)
      .run();
    return deleted.meta.changes ? respond({ deleted: true }) : conflict();
  } else if (action === 'trip-memo' && me) {
    const idea = state.ideas.find((i) => i.id === body.idea);
    if (!idea || (!manager && idea.author !== me.id))
      return fail('denied', 403);
    idea.memo = memoText;
  } else if ((action === 'idea' || action === 'edit') && me) {
    const allowedDays = travelDates(body.allowedDays);
    const blockedDays = travelDates(body.blockedDays);
    const title = label(body.title, 60),
      nights = body.nights;
    if (
      !allowedDays ||
      !blockedDays ||
      !title ||
      typeof nights !== 'number' ||
      !Number.isInteger(nights) ||
      nights < 0 ||
      nights > 30
    )
      return fail('invalid');
    if (action === 'edit') {
      const idea = state.ideas.find((i) => i.id === body.idea);
      if (
        !idea ||
        idea.start ||
        idea.planId ||
        (!manager && idea.author !== me.id)
      )
        return fail('denied', 403);
      if (memo !== undefined) idea.memo = memoText;
      idea.title = title;
      idea.nights = nights;
      idea.allowedDays = allowedDays;
      idea.blockedDays = blockedDays;
    } else {
      if (state.ideas.length >= 100) return fail('full');
      state.ideas.unshift({
        id: randomHex(10),
        title,
        memo: memoText,
        nights,
        allowedDays,
        blockedDays,
        author: me.id,
      });
    }
  } else {
    const idea = state.ideas.find((item) => item.id === body.idea);
    if (!idea || idea.planId) return conflict();
    if (
      action === 'remove' &&
      !idea.start &&
      (manager || me?.id === idea.author)
    ) {
      state.ideas = state.ideas.filter((item) => item !== idea);
    } else if (action === 'confirm') {
      const { start } = body;
      if (idea.start) return conflict();
      if (
        typeof start !== 'string' ||
        !canStart(state.members, start, idea.nights, today, idea, state.ideas)
      )
        return fail('dates');
      idea.start = start;
    } else if (action === 'unconfirm' && manager) {
      if (!idea.start) return conflict();
      delete idea.start;
    } else if (action === 'build-plan' && manager) {
      const start = idea.start;
      if (!start) return conflict();
      const { mode } = body;
      const destination = label(body.destination, 100);
      if (!destination || (mode !== 'naver' && mode !== 'osm'))
        return fail('invalid');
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
      editToken = randomHex(28);
      // Conditional insert and group update run in one D1 transaction. A stale
      // request cannot create an orphan plan, even with two simultaneous taps.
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
          row.id,
          row.revision,
        );
    } else return fail('denied', 403);
  }
  const json = JSON.stringify(state);
  if (new TextEncoder().encode(json).length > 1500000) return fail('full');
  const update = db
    .prepare(
      'UPDATE travel_groups SET state_json=?,locked=?,revision=revision+1 WHERE id=? AND revision=?',
    )
    .bind(json, row.locked, row.id, row.revision);
  const result = newPlan
    ? (await db.batch([newPlan, update]))[1]
    : await update.run();
  if (!result.meta.changes) return conflict();
  return viewer
    ? respond({
        group: await view(
          state,
          { ...row, revision: row.revision + 1 },
          viewer,
        ),
        editToken,
        memberToken,
      })
    : respond({ left: true });
}
