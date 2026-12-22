import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import { isSport, isRacketSport, type SportId, type RacketFormat } from '../domain/sports';
import { toLocalInput } from '../domain/draft';
import {
  COURTS,
  COURT_LABELS,
  POSITIONS,
  type CourtId,
  type Draft,
  type PositionId,
  type SkillLevel,
} from '../domain/types';
import { CLOUD_ENABLED, SUPABASE_KEY, SUPABASE_URL } from './config';
import { friendlyJoinError } from './errors';
import {
  normalizeProfileMediaUrl,
  normalizeProfilePositions,
  normalizeProfileSkill,
  validateNickname,
} from '../domain/profile';
import { isEmailIdentifier, normalizeUsername, usernameFromEmail, usernameToEmail } from '../domain/account';
import { normalizeAvailabilitySlots, type AvailabilitySlot } from '../domain/availability';
import { normalizeMyPositions, validateGameEdit, validateMyPositions, type GameEditInput } from '../domain/gameEdit';

export const supabase: SupabaseClient | null = CLOUD_ENABLED ? createClient(SUPABASE_URL, SUPABASE_KEY) : null;

export type DataMode = 'cloud' | 'demo';

export interface GameRegistration {
  playerId: string;
  name: string;
  position: PositionId | null;
  positions?: PositionId[];
  skillLevel?: SkillLevel;
}

export interface Game {
  sport?: SportId;
  venue?: string;
  indoor?: boolean;
  racketFormat?: RacketFormat;
  durationMin?: number;
  courtIds?: CourtId[];
  id: string;
  title: string;
  startsAt: string;
  court: CourtId;
  maxPlayers: number;
  status: string;
  hostId: string | null;
  registrations: GameRegistration[];
}

export interface SessionUser {
  preferredPositions?: PositionId[];
  id: string;
  username: string;
  name: string;
  avatarUrl?: string | null;
  coverUrl?: string | null;
}

export interface UserProfile {
  id: string;
  username: string;
  nickname: string;
  preferredPositions: PositionId[];
  skillLevel: SkillLevel;
  avatarUrl: string | null;
  coverUrl: string | null;
  acceptsGameInvites: boolean;
  availabilitySlots: AvailabilitySlot[];
}

interface RawRegistration {
  player_id: string;
  preferred_position: string | null;
  preferred_positions?: unknown;
  profiles:
    { nickname: string; skill_level?: string | null } | { nickname: string; skill_level?: string | null }[] | null;
}

interface RawGame {
  sport?: string;
  venue?: string | null;
  indoor?: boolean;
  racket_format?: RacketFormat | null;
  duration_min?: number;
  court_ids?: CourtId[] | null;
  id: string;
  title: string;
  starts_at: string;
  court: string;
  max_players: number;
  status: string;
  host_id: string | null;
  registrations: RawRegistration[] | null;
}

const POSITION_SET = new Set(POSITIONS.map(({ id }) => id));
const DEMO_STORAGE_KEY = 'yqj-demo-games-v1';
const DEMO_PROFILE_KEY = 'yqj-demo-profile-v1';

let mode: DataMode = supabase ? 'cloud' : 'demo';

export function dataMode(): DataMode {
  return mode;
}

/** 云端不可用时整体降级到本地存储，保证断网也能发布/报名/演示。 */
function isLocalMode(): boolean {
  return !supabase || mode === 'demo';
}

function courtFromLabel(label: string): CourtId {
  const found = COURTS.find((court) => court.label === label);
  return found?.id ?? 'west';
}

function toLocalISO(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : toLocalInput(date);
}

function readDemoGames(): Game[] {
  try {
    const raw = localStorage.getItem(DEMO_STORAGE_KEY);
    if (!raw) return seedDemoGames();
    const parsed = JSON.parse(raw) as Game[];
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : seedDemoGames();
  } catch {
    return seedDemoGames();
  }
}

function writeDemoGames(games: Game[]): void {
  try {
    localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(games));
  } catch {
    /* 本地存储不可用时只影响刷新后的记忆，不影响当前会话 */
  }
}

/** 仅本地演示模式使用：改期确认后同步更新本地球局时间。 */
export function updateLocalGameStartTime(gameId: string, startsAt: string): void {
  const games = readDemoGames();
  const target = games.find((game) => game.id === gameId);
  if (!target) throw new Error('球局不存在');
  target.startsAt = startsAt;
  writeDemoGames(games);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new StorageEvent('storage', { key: DEMO_STORAGE_KEY }));
  }
}

function seedDemoGames(): Game[] {
  const base = new Date();
  base.setMinutes(0, 0, 0);
  // 晚上 8 点后打开演示，自动把示例球局挪到明天，避免一进来全是“已结束”。
  if (base.getHours() >= 20) base.setDate(base.getDate() + 1);
  const at = (hour: number, minute: number) => {
    const date = new Date(base);
    date.setHours(hour, minute, 0, 0);
    return toLocalInput(date);
  };
  return [
    {
      id: 'demo-west',
      title: '下班来打两局',
      startsAt: at(19, 30),
      court: 'west',
      maxPlayers: 8,
      status: 'open',
      hostId: null,
      registrations: [
        { playerId: 'd1', name: '阿泽', position: 'setter' },
        { playerId: 'd2', name: '小林', position: 'outside' },
        { playerId: 'd3', name: 'Mia', position: 'middle' },
        { playerId: 'd4', name: '周周', position: 'flexible' },
      ],
    },
    {
      id: 'demo-middle',
      title: '缺个二传，来不？',
      startsAt: at(20, 0),
      court: 'middle',
      maxPlayers: 12,
      status: 'open',
      hostId: null,
      registrations: [
        { playerId: 'd5', name: '林一', position: 'outside' },
        { playerId: 'd6', name: 'K', position: 'outside' },
        { playerId: 'd7', name: '陈默', position: 'libero' },
        { playerId: 'd8', name: '大壮', position: 'middle' },
        { playerId: 'd9', name: '小满', position: 'flexible' },
      ],
    },
    {
      id: 'demo-east',
      title: '零基础也欢迎',
      startsAt: at(20, 30),
      court: 'east',
      maxPlayers: 10,
      status: 'open',
      hostId: null,
      registrations: [
        { playerId: 'd10', name: '雨桐', position: 'flexible' },
        { playerId: 'd11', name: '阿七', position: 'outside' },
      ],
    },
  ];
}

function mapGame(row: RawGame): Game {
  const registrations = (row.registrations ?? []).map((item) => {
    const profile = Array.isArray(item.profiles) ? item.profiles[0] : item.profiles;
    const position =
      item.preferred_position && POSITION_SET.has(item.preferred_position as PositionId)
        ? (item.preferred_position as PositionId)
        : null;
    return {
      playerId: item.player_id,
      name: profile?.nickname ?? '球友',
      position,
      positions: Array.isArray(item.preferred_positions)
        ? [...new Set(item.preferred_positions.filter((id): id is PositionId => POSITION_SET.has(id as PositionId)))]
        : [],
      skillLevel: profile?.skill_level ? normalizeProfileSkill(profile.skill_level) : undefined,
    };
  });
  return {
    id: row.id,
    sport: isSport(row.sport) ? row.sport : 'volleyball',
    venue: row.venue ?? undefined,
    indoor: row.indoor,
    racketFormat: row.racket_format ?? undefined,
    durationMin: row.duration_min,
    courtIds: row.court_ids?.filter((id) => COURTS.some((court) => court.id === id)),
    title: row.title,
    startsAt: toLocalISO(row.starts_at),
    court: courtFromLabel(row.court),
    maxPlayers: row.max_players,
    status: row.status,
    hostId: row.host_id,
    registrations,
  };
}

export async function listGames(): Promise<Game[]> {
  if (!supabase) {
    mode = 'demo';
    return readDemoGames();
  }
  const { data, error } = await supabase
    .from('games')
    .select('*,registrations(*,profiles(nickname,skill_level))')
    .neq('status', 'cancelled')
    .gte('starts_at', new Date(Date.now() - 3_600_000).toISOString())
    .order('starts_at');
  if (error) {
    mode = 'demo';
    return readDemoGames();
  }
  mode = 'cloud';
  return ((data as unknown as RawGame[]) ?? []).map(mapGame);
}

/**
 * 读取“我参与过的球局”（含历史），用于个人画像、参与频率和常一起运动的球友统计。
 * 列表首页只拉未来球局；这里单独补一次历史记录，失败时返回空数组不影响主流程。
 */
export async function listUserGameHistory(user: SessionUser): Promise<Game[]> {
  if (isLocalMode()) {
    return readDemoGames().filter(
      (game) => game.hostId === user.id || game.registrations.some((registration) => registration.playerId === user.id),
    );
  }
  if (!supabase) return [];
  try {
    const [hostedResult, joinedResult] = await Promise.all([
      supabase.from('games').select('id').eq('host_id', user.id).neq('status', 'cancelled').limit(200),
      supabase.from('registrations').select('game_id').eq('player_id', user.id).limit(500),
    ]);
    if (hostedResult.error || joinedResult.error) return [];
    const ids = new Set<string>();
    for (const row of hostedResult.data ?? []) {
      if (typeof row.id === 'string') ids.add(row.id);
    }
    for (const row of joinedResult.data ?? []) {
      if (typeof row.game_id === 'string') ids.add(row.game_id);
    }
    if (ids.size === 0) return [];
    const { data, error } = await supabase
      .from('games')
      .select('*,registrations(*,profiles(nickname,skill_level))')
      .in('id', Array.from(ids))
      .neq('status', 'cancelled')
      .order('starts_at', { ascending: false })
      .limit(200);
    if (error) return [];
    return ((data as unknown as RawGame[]) ?? []).map(mapGame);
  } catch {
    return [];
  }
}

async function ensureProfile(user: User): Promise<void> {
  if (!supabase) return;
  const metadata = user.user_metadata as { nickname?: string; username?: string } | null;
  const username = metadata?.username?.trim() || usernameFromEmail(user.email);
  const nickname = metadata?.nickname?.trim() || username;
  const { error } = await supabase.from('profiles').upsert({ id: user.id, nickname }, { onConflict: 'id' });
  if (error) throw new Error(error.message);
}

function sessionUserFromAuthUser(user: User): SessionUser {
  const metadata = user.user_metadata as { nickname?: string; username?: string } | null;
  const username = metadata?.username?.trim() || usernameFromEmail(user.email);
  return {
    id: user.id,
    username,
    name: metadata?.nickname?.trim() || username,
  };
}

function authErrorMessage(message: string): string {
  const lower = message.toLowerCase();
  if (
    lower.includes('already registered') ||
    lower.includes('already exists') ||
    lower.includes('user_already_exists') ||
    lower.includes('duplicate key')
  ) {
    return '该账户名已被使用，请换一个账户名';
  }
  if (lower.includes('invalid login credentials') || lower.includes('invalid_credentials')) {
    return '账户名或密码错误';
  }
  return message;
}

/**
 * profiles.username 的唯一索引由迁移 0007 创建；迁移尚未执行时忽略缺失列，
 * 注册时仍由 auth.users 内部邮箱的唯一性保证账户名不重复。
 */
export async function isUsernameAvailable(username: string): Promise<boolean> {
  if (!supabase) return true;
  const { data, error } = await supabase
    .from('profiles')
    .select('id')
    .eq('username', normalizeUsername(username))
    .maybeSingle();
  if (error) return true;
  return !data;
}

interface RawProfile {
  id: string;
  username: string | null;
  nickname: string | null;
  preferred_positions: unknown;
  skill_level: string | null;
  avatar_url?: string | null;
  cover_url?: string | null;
  accepts_game_invites?: boolean | null;
  availability_slots?: unknown;
}

function mapProfile(raw: RawProfile, fallback?: SessionUser | null): UserProfile {
  const username = raw.username?.trim() || fallback?.username || '球友';
  return {
    id: raw.id,
    username,
    nickname: raw.nickname?.trim() || fallback?.name || username,
    preferredPositions: normalizeProfilePositions(raw.preferred_positions),
    skillLevel: normalizeProfileSkill(raw.skill_level),
    avatarUrl:
      raw.avatar_url !== undefined
        ? normalizeProfileMediaUrl(raw.avatar_url)
        : normalizeProfileMediaUrl(fallback?.avatarUrl),
    coverUrl:
      raw.cover_url !== undefined
        ? normalizeProfileMediaUrl(raw.cover_url)
        : normalizeProfileMediaUrl(fallback?.coverUrl),
    acceptsGameInvites: raw.accepts_game_invites === true,
    availabilitySlots: normalizeAvailabilitySlots(raw.availability_slots),
  };
}

function emptyProfile(user: SessionUser): UserProfile {
  return {
    id: user.id,
    username: user.username,
    nickname: user.name,
    preferredPositions: [],
    skillLevel: 'casual',
    avatarUrl: normalizeProfileMediaUrl(user.avatarUrl),
    coverUrl: normalizeProfileMediaUrl(user.coverUrl),
    acceptsGameInvites: false,
    availabilitySlots: [],
  };
}

export async function getProfile(user: SessionUser): Promise<UserProfile> {
  if (isLocalMode()) {
    try {
      const raw = localStorage.getItem(DEMO_PROFILE_KEY);
      if (raw) {
        const stored = JSON.parse(raw) as Partial<UserProfile>;
        return {
          id: user.id,
          username: stored.username || user.username,
          nickname: stored.nickname || user.name,
          preferredPositions: normalizeProfilePositions(stored.preferredPositions),
          skillLevel: normalizeProfileSkill(stored.skillLevel),
          avatarUrl: normalizeProfileMediaUrl(stored.avatarUrl),
          coverUrl: normalizeProfileMediaUrl(stored.coverUrl),
          acceptsGameInvites: stored.acceptsGameInvites === true,
          availabilitySlots: normalizeAvailabilitySlots(stored.availabilitySlots),
        };
      }
    } catch {
      /* 忽略本地资料解析失败，回退到当前登录信息 */
    }
    return emptyProfile(user);
  }
  if (!supabase) return emptyProfile(user);
  const { data, error } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle();
  if (error) throw new Error('个人资料加载失败：' + error.message);
  if (!data) return emptyProfile(user);
  return mapProfile(data as RawProfile, user);
}

export interface ProfileUpdate {
  nickname: string;
  preferredPositions: PositionId[];
  skillLevel: SkillLevel;
}

export async function updateProfile(user: SessionUser, patch: ProfileUpdate): Promise<UserProfile> {
  const nickname = patch.nickname.trim();
  const issue = validateNickname(nickname);
  if (issue) throw new Error(issue);
  const preferredPositions = normalizeProfilePositions(patch.preferredPositions);
  const skillLevel = normalizeProfileSkill(patch.skillLevel);
  if (isLocalMode()) {
    const existing = await getProfile(user);
    const profile: UserProfile = {
      id: user.id,
      username: user.username,
      nickname,
      preferredPositions,
      skillLevel,
      avatarUrl: existing.avatarUrl,
      coverUrl: existing.coverUrl,
      acceptsGameInvites: existing.acceptsGameInvites,
      availabilitySlots: existing.availabilitySlots,
    };
    try {
      localStorage.setItem(DEMO_PROFILE_KEY, JSON.stringify(profile));
      const raw = localStorage.getItem('yqj-demo-user');
      if (raw) {
        const stored = JSON.parse(raw) as Record<string, unknown>;
        localStorage.setItem(
          'yqj-demo-user',
          JSON.stringify({
            ...stored,
            name: nickname,
            username: profile.username,
            avatarUrl: profile.avatarUrl,
            coverUrl: profile.coverUrl,
          }),
        );
      }
    } catch {
      /* 本地存储不可用时只影响刷新后的记忆 */
    }
    return profile;
  }
  if (!supabase) throw new Error('云端未配置');
  const { data: authData } = await supabase.auth.getUser();
  if (authData.user) await ensureProfile(authData.user);
  const { data, error } = await supabase
    .from('profiles')
    .update({ nickname, preferred_positions: preferredPositions, skill_level: skillLevel })
    .eq('id', user.id)
    .select('*')
    .single();
  if (error || !data) throw new Error('资料保存失败：' + (error?.message ?? '请稍后重试'));
  const { error: authError } = await supabase.auth.updateUser({ data: { nickname } });
  if (authError) throw new Error('资料已保存，但登录昵称同步失败：' + authError.message);
  return mapProfile(data as RawProfile, { ...user, name: nickname });
}

export interface ProfileImageUpdate {
  avatarUrl?: string | null;
  coverUrl?: string | null;
}

/** 单独更新头像/背景图，不触碰表单里尚未保存的昵称和位置偏好。 */
export async function updateProfileImages(user: SessionUser, patch: ProfileImageUpdate): Promise<UserProfile> {
  const avatarUrl = patch.avatarUrl === undefined ? undefined : normalizeProfileMediaUrl(patch.avatarUrl);
  const coverUrl = patch.coverUrl === undefined ? undefined : normalizeProfileMediaUrl(patch.coverUrl);
  if (isLocalMode()) {
    const existing = await getProfile(user);
    const profile: UserProfile = {
      ...existing,
      avatarUrl: avatarUrl !== undefined ? avatarUrl : existing.avatarUrl,
      coverUrl: coverUrl !== undefined ? coverUrl : existing.coverUrl,
    };
    try {
      localStorage.setItem(DEMO_PROFILE_KEY, JSON.stringify(profile));
      const raw = localStorage.getItem('yqj-demo-user');
      if (raw) {
        const stored = JSON.parse(raw) as Record<string, unknown>;
        localStorage.setItem(
          'yqj-demo-user',
          JSON.stringify({
            ...stored,
            name: profile.nickname,
            username: profile.username,
            avatarUrl: profile.avatarUrl,
            coverUrl: profile.coverUrl,
          }),
        );
      }
    } catch {
      /* 本地存储不可用时只影响刷新后的记忆 */
    }
    return profile;
  }
  if (!supabase) throw new Error('云端未配置');
  const fields: { avatar_url?: string | null; cover_url?: string | null } = {};
  if (avatarUrl !== undefined) fields.avatar_url = avatarUrl;
  if (coverUrl !== undefined) fields.cover_url = coverUrl;
  if (Object.keys(fields).length === 0) return getProfile(user);
  const { data: authData } = await supabase.auth.getUser();
  if (authData.user) await ensureProfile(authData.user);
  const { data, error } = await supabase.from('profiles').update(fields).eq('id', user.id).select('*').single();
  if (error || !data) throw new Error('图片保存失败：' + (error?.message ?? '请稍后重试'));
  return mapProfile(data as RawProfile, user);
}

export interface InvitePreferencesUpdate {
  acceptsGameInvites: boolean;
  availabilitySlots: AvailabilitySlot[];
}

/** 单独保存「是否接收球局邀请」和每周可用时段，不改动昵称、位置偏好和水平。 */
export async function updateInvitePreferences(user: SessionUser, patch: InvitePreferencesUpdate): Promise<UserProfile> {
  const availabilitySlots = normalizeAvailabilitySlots(patch.availabilitySlots);
  const acceptsGameInvites = patch.acceptsGameInvites === true;
  if (isLocalMode()) {
    const existing = await getProfile(user);
    const profile: UserProfile = {
      ...existing,
      acceptsGameInvites,
      availabilitySlots,
    };
    try {
      localStorage.setItem(DEMO_PROFILE_KEY, JSON.stringify(profile));
    } catch {
      /* 本地存储不可用时只影响刷新后的记忆 */
    }
    return profile;
  }
  if (!supabase) throw new Error('云端未配置');
  const { data: authData } = await supabase.auth.getUser();
  if (authData.user) await ensureProfile(authData.user);
  const { data, error } = await supabase
    .from('profiles')
    .update({ accepts_game_invites: acceptsGameInvites, availability_slots: availabilitySlots })
    .eq('id', user.id)
    .select('*')
    .single();
  if (error || !data) {
    if (error?.code === '42703' || error?.code === 'PGRST204') {
      throw new Error('邀请设置尚未启用：请先在 Supabase SQL Editor 执行 202612160012_smart_fill_invites.sql。');
    }
    throw new Error('邀请设置保存失败：' + (error?.message ?? '请稍后重试'));
  }
  return mapProfile(data as RawProfile, user);
}

export async function createGame(draft: Draft, hostName?: string): Promise<string> {
  const sport = draft.sport ?? 'volleyball';
  const racketFormat = isRacketSport(sport) ? (draft.racketFormat ?? 'singles') : undefined;
  if (isLocalMode()) {
    const games = readDemoGames();
    const id = `local-${Date.now()}`;
    const game: Game = {
      id,
      title: draft.title,
      sport,
      racketFormat,
      venue: draft.venue?.trim(),
      indoor: draft.indoor,
      durationMin: draft.durationMin,
      courtIds: draft.courtIds,
      startsAt: draft.startsAt,
      court: draft.courtIds[0] ?? 'west',
      maxPlayers: draft.targetPlayers,
      status: 'open',
      hostId: 'demo-user',
      registrations: [{ playerId: 'demo-user', name: hostName ?? '我', position: null }],
    };
    writeDemoGames([game, ...games]);
    return id;
  }
  if (!supabase) throw new Error('云端未配置');
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) throw new Error('请先登录再发布球局');
  await ensureProfile(userData.user);
  const { data, error } = await supabase
    .from('games')
    .insert({
      host_id: userData.user.id,
      title: draft.title,
      starts_at: new Date(draft.startsAt).toISOString(),
      court: COURT_LABELS[draft.courtIds[0] ?? 'west'],
      max_players: draft.targetPlayers,
      sport,
      venue: draft.venue?.trim() || null,
      indoor: draft.indoor ?? false,
      racket_format: racketFormat ?? null,
      duration_min: draft.durationMin,
      court_ids: draft.courtIds,
    })
    .select('id')
    .single();
  if (error || !data) throw new Error(error?.message ?? '创建失败');
  const { error: joinError } = await supabase.rpc('join_game', {
    p_game_id: data.id as string,
    p_position: null,
  });
  if (joinError) throw new Error(`球局已创建，但自动报名失败：${friendlyJoinError(joinError.message)}`);
  return data.id as string;
}

export async function joinGame(gameId: string, user: SessionUser | null, positions: PositionId[] = []): Promise<void> {
  if (isLocalMode()) {
    const games = readDemoGames();
    const target = games.find((game) => game.id === gameId);
    if (!target) throw new Error('球局不存在');
    if (target.registrations.length >= target.maxPlayers) throw new Error('球局已满');
    if (user && target.registrations.some((item) => item.playerId === user.id)) throw new Error('你已经报名了');
    target.registrations.push({
      playerId: user?.id ?? `guest-${Date.now()}`,
      name: user?.name ?? '我',
      position: positions[0] ?? null,
      positions,
    });
    writeDemoGames(games);
    return;
  }
  if (!supabase) throw new Error('云端未配置');
  const { error } = await supabase.rpc('join_game', {
    p_game_id: gameId,
    p_position: positions[0] ?? null,
    ...(positions.length > 0 ? { p_positions: positions } : {}),
  });
  if (error) throw new Error(friendlyJoinError(error.message));
}

export async function leaveGame(gameId: string, user: SessionUser): Promise<void> {
  if (isLocalMode()) {
    const games = readDemoGames();
    const game = games.find((item) => item.id === gameId);
    if (game) {
      game.registrations = game.registrations.filter((registration) => registration.playerId !== user.id);
      writeDemoGames(games);
    }
    return;
  }
  if (!supabase) throw new Error('云端未配置');
  const { error } = await supabase.rpc('leave_game', { p_game_id: gameId });
  if (error) throw new Error('退出失败：' + error.message);

  // 删除策略过滤掉记录时，SQL 可能成功执行但没有删掉任何行。
  const { data, error: checkError } = await supabase
    .from('registrations')
    .select('game_id')
    .eq('game_id', gameId)
    .eq('player_id', user.id)
    .maybeSingle();
  if (checkError) throw new Error('暂时无法确认退出结果，请刷新球局。');
  if (data) throw new Error('报名仍在，暂时无法退出球局。');
}

/** 房主修改已发布球局的时间、地点和场地。 */
export async function updateGameDetails(
  gameId: string,
  user: SessionUser,
  input: GameEditInput,
  sport: SportId = 'volleyball',
): Promise<void> {
  const invalid = validateGameEdit(input, sport);
  if (invalid) throw new Error(invalid);
  if (isLocalMode()) {
    const games = readDemoGames();
    const target = games.find((game) => game.id === gameId);
    if (!target) throw new Error('球局不存在');
    if (target.hostId !== user.id) throw new Error('只有当前房主可以修改球局');
    if (target.status !== 'open' && target.status !== 'full') throw new Error('球局已关闭');
    target.startsAt = input.startsAt;
    target.venue = input.venue.trim() || undefined;
    target.indoor = input.indoor;
    target.courtIds = [...input.courtIds];
    target.court = input.courtIds[0] ?? target.court;
    writeDemoGames(games);
    return;
  }
  if (!supabase) throw new Error('云端未配置');
  const { error } = await supabase.rpc('update_game_details', {
    p_game_id: gameId,
    p_starts_at: new Date(input.startsAt).toISOString(),
    p_venue: input.venue.trim() || null,
    p_indoor: input.indoor,
    p_court_ids: input.courtIds,
  });
  if (error?.code === 'PGRST202') {
    throw new Error('球局时间地点修改尚未在数据库启用，请先执行 202612220014_game_edit_positions.sql。');
  }
  if (error) throw new Error(error.message);
}

/** 已报名球友在球局发布后调整自己的排球位置。 */
export async function updateMyGamePositions(gameId: string, user: SessionUser, positions: PositionId[]): Promise<void> {
  const choices = normalizeMyPositions(positions);
  const invalid = validateMyPositions(choices);
  if (invalid) throw new Error(invalid);
  if (isLocalMode()) {
    const games = readDemoGames();
    const target = games.find((game) => game.id === gameId);
    if (!target) throw new Error('球局不存在');
    if (target.status !== 'open' && target.status !== 'full') throw new Error('球局已关闭');
    if ((target.sport ?? 'volleyball') !== 'volleyball') throw new Error('只有排球球局可以调整位置');
    const registration = target.registrations.find((item) => item.playerId === user.id);
    if (!registration) throw new Error('你还没有报名这场球局');
    registration.position = choices[0] ?? null;
    registration.positions = choices;
    writeDemoGames(games);
    return;
  }
  if (!supabase) throw new Error('云端未配置');
  const { error } = await supabase.rpc('update_my_game_position', {
    p_game_id: gameId,
    p_positions: choices,
  });
  if (error?.code === 'PGRST202') {
    throw new Error('位置调整尚未在数据库启用，请先执行 202612220014_game_edit_positions.sql。');
  }
  if (error) throw new Error(error.message);
}

export async function getSessionUser(): Promise<SessionUser | null> {
  if (isLocalMode()) {
    const raw = localStorage.getItem('yqj-demo-user');
    if (!raw) return null;
    const stored = JSON.parse(raw) as Partial<SessionUser> & { email?: string };
    return {
      id: stored.id ?? 'demo-user',
      username: stored.username ?? (stored.email ? usernameFromEmail(stored.email) : '我'),
      name: stored.name ?? '我',
      avatarUrl: normalizeProfileMediaUrl(stored.avatarUrl),
      coverUrl: normalizeProfileMediaUrl(stored.coverUrl),
    };
  }
  if (!supabase) return null;
  try {
    const { data } = await supabase.auth.getUser();
    const user = data.user;
    if (!user) return null;
    return sessionUserFromAuthUser(user);
  } catch {
    return null;
  }
}

export async function signIn(identifier: string, password: string): Promise<void> {
  const trimmed = identifier.trim();
  if (isLocalMode()) {
    const username = isEmailIdentifier(trimmed) ? usernameFromEmail(trimmed) : normalizeUsername(trimmed);
    localStorage.setItem(
      'yqj-demo-user',
      JSON.stringify({
        id: 'demo-user',
        username,
        name: username || '我',
      }),
    );
    return;
  }
  if (!supabase) throw new Error('云端未配置');
  const email = isEmailIdentifier(trimmed) ? trimmed : usernameToEmail(trimmed);
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw new Error(authErrorMessage(error.message));
}

export async function signUp(username: string, password: string, nickname: string): Promise<void> {
  const normalized = normalizeUsername(username);
  if (isLocalMode()) {
    localStorage.setItem(
      'yqj-demo-user',
      JSON.stringify({ id: 'demo-user', username: normalized, name: nickname.trim() || normalized || '我' }),
    );
    return;
  }
  if (!supabase) throw new Error('云端未配置');
  if (!(await isUsernameAvailable(normalized))) {
    throw new Error('该账户名已被使用，请换一个账户名');
  }
  const { data, error } = await supabase.auth.signUp({
    email: usernameToEmail(normalized),
    password,
    options: { data: { nickname: nickname.trim() || normalized, username: normalized } },
  });
  if (error) throw new Error(authErrorMessage(error.message));
  if (data.user && (data.user.identities?.length ?? 0) === 0) {
    throw new Error('该账户名已被使用，请换一个账户名');
  }
  if (!data.session) throw new Error('注册成功但未建立会话，请稍后直接登录');
  if (data.user) await ensureProfile(data.user);
}

export async function signOut(): Promise<void> {
  if (isLocalMode()) {
    localStorage.removeItem('yqj-demo-user');
    return;
  }
  if (!supabase) return;
  await supabase.auth.signOut();
}

export function onAuthChange(onChange: (user: SessionUser | null) => void): () => void {
  if (!supabase) return () => undefined;
  const { data } = supabase.auth.onAuthStateChange((_event, session) => {
    const user = session?.user;
    onChange(user ? sessionUserFromAuthUser(user) : null);
  });
  return () => data.subscription.unsubscribe();
}

/** 订阅球局变化：云端走 Realtime，演示模式走 storage 事件。 */
export function subscribeGames(onChange: () => void): () => void {
  if (!supabase) {
    const handler = (event: StorageEvent) => {
      if (event.key === DEMO_STORAGE_KEY) onChange();
    };
    window.addEventListener('storage', handler);
    return () => window.removeEventListener('storage', handler);
  }
  let timer: number | undefined;
  const debounced = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(onChange, 250);
  };
  const channel = supabase
    .channel('public-games-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'games' }, debounced)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'registrations' }, debounced)
    .subscribe();
  return () => {
    window.clearTimeout(timer);
    void supabase.removeChannel(channel);
  };
}
