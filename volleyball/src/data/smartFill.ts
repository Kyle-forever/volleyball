import { normalizeProfilePositions, normalizeProfileSkill } from '../domain/profile';
import {
  FILL_TIER_LABELS,
  INVITE_TTL_HOURS,
  normalizeDeclineReason,
  normalizeInvitePosition,
  validateInviteMessage,
  type FillCandidate,
  type FillRelation,
  type FillSuggestion,
  type FillTier,
  type InviteDeclineReason,
} from '../domain/smartFill';
import { normalizeAvailabilitySlots } from '../domain/availability';
import { isSport, type SportId } from '../domain/sports';
import type { PositionId } from '../domain/types';
import { dataMode, supabase, type Game, type SessionUser } from './games';

export type InviteStatus = 'pending' | 'accepted' | 'declined' | 'expired' | 'cancelled';

export interface GameInvite {
  id: string;
  gameId: string;
  gameTitle: string;
  gameSport: SportId;
  gameStartsAt: string;
  gameVenue: string;
  hostId: string;
  hostName: string;
  hostAvatarUrl: string | null;
  inviteeId: string;
  inviteeName: string;
  position: PositionId | null;
  tier: FillTier;
  basis: string[];
  status: InviteStatus;
  declineReason: InviteDeclineReason | null;
  createdAt: string;
  respondedAt: string | null;
  expiresAt: string;
}

export interface CreateInviteInput {
  game: Game;
  candidate: FillCandidate;
  position: PositionId | null;
  tier: FillTier;
  basis: string[];
  message: string;
}

const DEMO_USERS_KEY = 'yqj-demo-community-users-v1';
const DEMO_FRIENDS_KEY = 'yqj-demo-friendships-v1';
const DEMO_MESSAGES_KEY = 'yqj-demo-direct-messages-v1';
const DEMO_GAMES_KEY = 'yqj-demo-games-v1';
const DEMO_INVITES_KEY = 'yqj-demo-game-invites-v1';

const PROFILE_COLUMNS =
  'id,username,nickname,avatar_url,skill_level,preferred_positions,accepts_game_invites,availability_slots';
const INVITE_COLUMNS =
  'id,game_id,host_id,invitee_id,position,tier,basis,status,decline_reason,created_at,responded_at,expires_at,' +
  'games!game_invites_game_id_fkey(title,sport,starts_at,venue,court),' +
  'host:profiles!game_invites_host_id_fkey(nickname,avatar_url),' +
  'invitee:profiles!game_invites_invitee_id_fkey(nickname,avatar_url)';

interface RawCandidateProfile {
  id: string;
  username?: string | null;
  nickname?: string | null;
  avatar_url?: string | null;
  skill_level?: string | null;
  preferred_positions?: unknown;
  accepts_game_invites?: boolean | null;
  availability_slots?: unknown;
}

interface RawInvite {
  id: string;
  game_id: string;
  host_id: string;
  invitee_id: string;
  position: string | null;
  tier: string;
  basis: unknown;
  status: string;
  decline_reason: string | null;
  created_at: string;
  responded_at: string | null;
  expires_at: string;
  games?:
    | {
        title?: string | null;
        sport?: string | null;
        starts_at?: string | null;
        venue?: string | null;
        court?: string | null;
      }
    | {
        title?: string | null;
        sport?: string | null;
        starts_at?: string | null;
        venue?: string | null;
        court?: string | null;
      }[]
    | null;
  host?:
    | { nickname?: string | null; avatar_url?: string | null }
    | { nickname?: string | null; avatar_url?: string | null }[]
    | null;
  invitee?:
    | { nickname?: string | null; avatar_url?: string | null }
    | { nickname?: string | null; avatar_url?: string | null }[]
    | null;
}

const DEMO_CANDIDATE_BASE: Array<{
  id: string;
  username: string;
  nickname: string;
  skillLevel: 'newbie' | 'casual' | 'advanced';
  positions: PositionId[];
  slots: string[];
}> = [
  {
    id: 'demo-lin',
    username: 'linyi',
    nickname: '林一',
    skillLevel: 'casual',
    positions: ['setter', 'receiver'],
    slots: ['2-evening', '5-afternoon'],
  },
  {
    id: 'demo-mia',
    username: 'mia',
    nickname: 'Mia',
    skillLevel: 'advanced',
    positions: ['outside', 'opposite'],
    slots: ['2-evening', '4-evening'],
  },
  {
    id: 'demo-zhou',
    username: 'zhouzhou',
    nickname: '周周',
    skillLevel: 'newbie',
    positions: ['middle', 'outside'],
    slots: ['2-evening', '6-afternoon'],
  },
  {
    id: 'demo-ze',
    username: 'aze',
    nickname: '阿泽',
    skillLevel: 'casual',
    positions: ['libero', 'receiver'],
    slots: ['2-evening'],
  },
];

function isLocalMode(): boolean {
  return dataMode() === 'demo' || !supabase;
}

function readDemo<T>(key: string): T | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeDemo(key: string, value: unknown): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* 本地演示存储不可用时忽略 */
  }
}

function firstJoined<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function inviteStatus(raw: RawInvite): InviteStatus {
  if (raw.status === 'pending' && raw.expires_at && new Date(raw.expires_at).getTime() <= Date.now()) {
    return 'expired';
  }
  if (
    raw.status === 'accepted' ||
    raw.status === 'declined' ||
    raw.status === 'expired' ||
    raw.status === 'cancelled'
  ) {
    return raw.status;
  }
  return 'pending';
}

function mapGameInvite(raw: RawInvite): GameInvite {
  const game = firstJoined(raw.games);
  const host = firstJoined(raw.host);
  const invitee = firstJoined(raw.invitee);
  const status = inviteStatus(raw);
  return {
    id: raw.id,
    gameId: raw.game_id,
    gameTitle: game?.title?.trim() || '排球球局',
    gameSport: isSport(game?.sport) ? (game.sport as SportId) : 'volleyball',
    gameStartsAt: game?.starts_at || raw.created_at,
    gameVenue: game?.venue?.trim() || game?.court || '场地待定',
    hostId: raw.host_id,
    hostName: host?.nickname?.trim() || '球友',
    hostAvatarUrl: host?.avatar_url ?? null,
    inviteeId: raw.invitee_id,
    inviteeName: invitee?.nickname?.trim() || '球友',
    position: normalizeInvitePosition(raw.position),
    tier: raw.tier === 'high' || raw.tier === 'good' ? raw.tier : 'consider',
    basis: Array.isArray(raw.basis) ? raw.basis.filter((item): item is string => typeof item === 'string') : [],
    status,
    declineReason: normalizeDeclineReason(raw.decline_reason),
    createdAt: raw.created_at,
    respondedAt: raw.responded_at,
    expiresAt: raw.expires_at,
  };
}

function smartFillError(
  error: { code?: string | null; message?: string | null } | null | undefined,
  fallback: string,
): Error {
  const code = error?.code ?? '';
  const message = error?.message ?? '';
  if (code === '42P01' || code === 'PGRST205' || code === '42703' || code === 'PGRST204' || code === 'PGRST202') {
    return new Error('排球智能补人功能尚未启用：请先在 Supabase SQL Editor 执行 202612160012_smart_fill_invites.sql。');
  }
  if (code === '42501' || /row-level security/i.test(message)) {
    return new Error(message || '当前操作没有权限，请刷新后重试。');
  }
  return new Error(message || fallback);
}

function demoUsers(
  viewer: SessionUser,
): Map<string, { nickname: string; username: string; avatarUrl: string | null; skillLevel: string | null }> {
  const stored =
    readDemo<
      Array<{ id: string; username?: string; nickname?: string; avatarUrl?: string | null; skillLevel?: string | null }>
    >(DEMO_USERS_KEY);
  const map = new Map<
    string,
    { nickname: string; username: string; avatarUrl: string | null; skillLevel: string | null }
  >();
  map.set(viewer.id, {
    nickname: viewer.name,
    username: viewer.username,
    avatarUrl: viewer.avatarUrl ?? null,
    skillLevel: null,
  });
  for (const peer of DEMO_CANDIDATE_BASE) {
    map.set(peer.id, {
      nickname: peer.nickname,
      username: peer.username,
      avatarUrl: null,
      skillLevel: peer.skillLevel,
    });
  }
  for (const user of stored ?? []) {
    if (!user?.id) continue;
    const previous = map.get(user.id);
    map.set(user.id, {
      nickname: user.nickname?.trim() || previous?.nickname || '球友',
      username: user.username?.trim() || previous?.username || '球友',
      avatarUrl: user.avatarUrl ?? previous?.avatarUrl ?? null,
      skillLevel: user.skillLevel ?? previous?.skillLevel ?? null,
    });
  }
  return map;
}

function demoFriendIds(viewerId: string): Set<string> {
  const stored = readDemo<Array<{ requesterId?: string; addresseeId?: string; status?: string }>>(DEMO_FRIENDS_KEY);
  const records = stored ?? [
    { requesterId: viewerId, addresseeId: 'demo-lin', status: 'accepted' },
    { requesterId: 'demo-mia', addresseeId: viewerId, status: 'accepted' },
    { requesterId: 'demo-zhou', addresseeId: viewerId, status: 'pending' },
    { requesterId: viewerId, addresseeId: 'demo-ze', status: 'pending' },
  ];
  const ids = new Set<string>();
  for (const record of records) {
    if (record.status !== 'accepted') continue;
    if (record.requesterId === viewerId && record.addresseeId) ids.add(record.addresseeId);
    if (record.addresseeId === viewerId && record.requesterId) ids.add(record.requesterId);
  }
  return ids;
}

function demoInvites(viewer: SessionUser): GameInvite[] {
  const stored = readDemo<GameInvite[]>(DEMO_INVITES_KEY);
  if (stored && Array.isArray(stored) && stored.length > 0) return stored;
  const host = demoUsers(viewer).get('demo-lin');
  const startsAt = new Date(Date.now() + 3 * 3_600_000).toISOString();
  const seeded: GameInvite[] = [
    {
      id: 'demo-invite-incoming-1',
      gameId: 'demo-east',
      gameTitle: '零基础也欢迎',
      gameSport: 'volleyball',
      gameStartsAt: startsAt,
      gameVenue: '东侧排球场',
      hostId: 'demo-lin',
      hostName: host?.nickname ?? '林一',
      hostAvatarUrl: host?.avatarUrl ?? null,
      inviteeId: viewer.id,
      inviteeName: viewer.name,
      position: 'receiver',
      tier: 'high',
      basis: ['位置：可补一传', '关系：好友优先'],
      status: 'pending',
      declineReason: null,
      createdAt: new Date().toISOString(),
      respondedAt: null,
      expiresAt: new Date(Date.now() + INVITE_TTL_HOURS * 3_600_000).toISOString(),
    },
  ];
  writeDemo(DEMO_INVITES_KEY, seeded);
  return seeded;
}

/** 演示模式种子：保证私信里能看到一张可操作的球局邀请卡片。 */
export function ensureDemoInviteSeed(viewer: SessionUser): void {
  if (!isLocalMode()) return;
  const invites = demoInvites(viewer);
  const seed = invites.find((invite) => invite.id === 'demo-invite-incoming-1');
  if (!seed) return;
  const messages = readDemo<Array<Record<string, unknown>>>(DEMO_MESSAGES_KEY);
  if (!messages) {
    writeDemo(DEMO_MESSAGES_KEY, [
      {
        id: 'demo-invite-message-1',
        senderId: 'demo-lin',
        recipientId: viewer.id,
        body: `邀请你加入「${seed.gameTitle}」`,
        createdAt: seed.createdAt,
        readAt: null,
        kind: 'game_invite',
        inviteId: seed.id,
      },
    ]);
    return;
  }
  if (messages.some((message) => message.kind === 'game_invite' && message.inviteId === seed.id)) return;
  writeDemo(DEMO_MESSAGES_KEY, [
    ...messages,
    {
      id: 'demo-invite-message-1',
      senderId: 'demo-lin',
      recipientId: viewer.id,
      body: `邀请你加入「${seed.gameTitle}」`,
      createdAt: seed.createdAt,
      readAt: null,
      kind: 'game_invite',
      inviteId: seed.id,
    },
  ]);
}

export async function listSmartFillCandidates(
  viewer: SessionUser,
  game: Game,
  games: Game[],
): Promise<FillCandidate[]> {
  const sport = game.sport ?? 'volleyball';
  if (isLocalMode()) {
    const users = demoUsers(viewer);
    const friends = demoFriendIds(viewer.id);
    const invites = demoInvites(viewer);
    const pending = new Set(
      invites
        .filter((invite) => invite.status === 'pending' && invite.gameId === game.id)
        .map((invite) => invite.inviteeId),
    );
    return DEMO_CANDIDATE_BASE.filter((peer) => !pending.has(peer.id)).map((peer) => {
      const info = users.get(peer.id);
      const friend = friends.has(peer.id);
      return {
        id: peer.id,
        username: info?.username ?? peer.username,
        nickname: info?.nickname ?? peer.nickname,
        avatarUrl: info?.avatarUrl ?? null,
        skillLevel: normalizeProfileSkill(info?.skillLevel),
        preferredPositions: peer.positions,
        availabilitySlots: normalizeAvailabilitySlots(peer.slots),
        acceptsGameInvites: true,
        relation: friend ? 'friend' : 'community',
        pastActivityStarts: games
          .filter(
            (item) =>
              (item.sport ?? 'volleyball') === sport &&
              item.registrations.some((player) => player.playerId === peer.id),
          )
          .map((item) => item.startsAt),
      } satisfies FillCandidate;
    });
  }
  if (!supabase) return [];
  const client = supabase;
  const { data, error } = await client
    .from('profiles')
    .select(PROFILE_COLUMNS)
    .eq('accepts_game_invites', true)
    .neq('id', viewer.id)
    .limit(300);
  if (error) throw smartFillError(error, '智能补人候选加载失败');
  const profiles = ((data ?? []) as unknown as RawCandidateProfile[]).filter(
    (profile) => profile.accepts_game_invites === true,
  );
  if (profiles.length === 0) return [];
  const ids = profiles.map((profile) => profile.id);

  const [{ data: friendshipRows }, { data: forumRows }, { data: inviteRows }] = await Promise.all([
    client
      .from('friendships')
      .select('requester_id,addressee_id,status')
      .or(`requester_id.eq.${viewer.id},addressee_id.eq.${viewer.id}`)
      .eq('status', 'accepted')
      .limit(500),
    client.from('forum_posts').select('author_id').eq('sport', sport).limit(500),
    client
      .from('game_invites')
      .select('invitee_id')
      .eq('game_id', game.id)
      .eq('host_id', viewer.id)
      .eq('status', 'pending')
      .gt('expires_at', new Date().toISOString()),
  ]);
  const friendIds = new Set<string>();
  for (const row of (friendshipRows ?? []) as Array<{ requester_id?: string; addressee_id?: string }>) {
    if (row.requester_id === viewer.id && row.addressee_id) friendIds.add(row.addressee_id);
    if (row.addressee_id === viewer.id && row.requester_id) friendIds.add(row.requester_id);
  }
  const communityIds = new Set<string>();
  for (const row of (forumRows ?? []) as Array<{ author_id?: string }>) {
    if (row.author_id) communityIds.add(row.author_id);
  }
  const pendingInviteeIds = new Set<string>();
  for (const row of (inviteRows ?? []) as Array<{ invitee_id?: string }>) {
    if (row.invitee_id) pendingInviteeIds.add(row.invitee_id);
  }

  const pastByPlayer = new Map<string, string[]>();
  try {
    const since = new Date(Date.now() - 90 * 24 * 3_600_000).toISOString();
    const { data: registrationRows } = await client
      .from('registrations')
      .select('player_id,games!inner(starts_at,sport)')
      .in('player_id', ids)
      .eq('games.sport', sport)
      .gte('games.starts_at', since)
      .limit(1000);
    for (const row of (registrationRows ?? []) as Array<{
      player_id?: string;
      games?: { starts_at?: string } | Array<{ starts_at?: string }>;
    }>) {
      const pastGame = firstJoined(row.games);
      if (!row.player_id || !pastGame?.starts_at) continue;
      const list = pastByPlayer.get(row.player_id) ?? [];
      list.push(pastGame.starts_at);
      pastByPlayer.set(row.player_id, list);
    }
  } catch {
    /* 历史活跃只做弱参考，查询失败不影响推荐 */
  }

  return profiles
    .filter((profile) => friendIds.has(profile.id) || communityIds.has(profile.id))
    .filter((profile) => !pendingInviteeIds.has(profile.id))
    .map((profile) => {
      const relation: FillRelation = friendIds.has(profile.id) ? 'friend' : 'community';
      return {
        id: profile.id,
        username: profile.username?.trim() || '球友',
        nickname: profile.nickname?.trim() || profile.username?.trim() || '球友',
        avatarUrl: profile.avatar_url ?? null,
        skillLevel: normalizeProfileSkill(profile.skill_level),
        preferredPositions: normalizeProfilePositions(profile.preferred_positions),
        availabilitySlots: normalizeAvailabilitySlots(profile.availability_slots),
        acceptsGameInvites: profile.accepts_game_invites === true,
        relation,
        pastActivityStarts: pastByPlayer.get(profile.id) ?? [],
      } satisfies FillCandidate;
    });
}

export async function getGameInvitesByIds(ids: string[]): Promise<GameInvite[]> {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (unique.length === 0) return [];
  if (isLocalMode()) {
    const all = readDemo<GameInvite[]>(DEMO_INVITES_KEY) ?? [];
    return all.filter((invite) => unique.includes(invite.id));
  }
  if (!supabase) return [];
  const { data, error } = await supabase.from('game_invites').select(INVITE_COLUMNS).in('id', unique);
  if (error) throw smartFillError(error, '球局邀请加载失败');
  return ((data ?? []) as unknown as RawInvite[]).map(mapGameInvite);
}

export async function getGameInviteById(id: string): Promise<GameInvite | null> {
  const list = await getGameInvitesByIds([id]);
  return list[0] ?? null;
}

export async function createGameInvite(viewer: SessionUser, input: CreateInviteInput): Promise<GameInvite> {
  const invalid = validateInviteMessage(input.message);
  if (invalid) throw new Error(invalid);
  const message = input.message.trim();
  const position = normalizeInvitePosition(input.position);
  const basis = Array.from(new Set(input.basis.filter(Boolean))).slice(0, 6);
  if (isLocalMode()) {
    const invites = demoInvites(viewer);
    const id = `demo-invite-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const now = new Date().toISOString();
    const invite: GameInvite = {
      id,
      gameId: input.game.id,
      gameTitle: input.game.title,
      gameSport: input.game.sport ?? 'volleyball',
      gameStartsAt: input.game.startsAt,
      gameVenue: input.game.venue || input.game.court,
      hostId: viewer.id,
      hostName: viewer.name,
      hostAvatarUrl: viewer.avatarUrl ?? null,
      inviteeId: input.candidate.id,
      inviteeName: input.candidate.nickname,
      position,
      tier: input.tier,
      basis,
      status: 'pending',
      declineReason: null,
      createdAt: now,
      respondedAt: null,
      expiresAt: new Date(Date.now() + INVITE_TTL_HOURS * 3_600_000).toISOString(),
    };
    writeDemo(DEMO_INVITES_KEY, [invite, ...invites]);
    const messages = readDemo<Array<Record<string, unknown>>>(DEMO_MESSAGES_KEY) ?? [];
    messages.push({
      id: `demo-invite-message-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      senderId: viewer.id,
      recipientId: input.candidate.id,
      body: message || `邀请你加入「${input.game.title}」`,
      createdAt: now,
      readAt: null,
      kind: 'game_invite',
      inviteId: id,
    });
    writeDemo(DEMO_MESSAGES_KEY, messages);
    return invite;
  }
  if (!supabase) throw new Error('云端未配置');
  const { data, error } = await supabase.rpc('create_game_invite', {
    p_game_id: input.game.id,
    p_invitee_id: input.candidate.id,
    p_position: position,
    p_tier: input.tier,
    p_basis: basis,
    p_message: message || null,
  });
  if (error) throw smartFillError(error, '发送邀请失败');
  const inviteId =
    typeof data === 'string'
      ? data
      : Array.isArray(data) && typeof data[0] === 'string'
        ? data[0]
        : (data as { id?: string } | null)?.id;
  if (!inviteId) throw new Error('邀请已发送，但未能读取邀请记录，请刷新私信查看。');
  const invite = await getGameInviteById(inviteId);
  if (!invite) throw new Error('邀请已发送，但未能读取邀请记录，请刷新私信查看。');
  return invite;
}

export async function respondGameInvite(
  viewer: SessionUser,
  inviteId: string,
  accept: boolean,
  reason?: InviteDeclineReason | null,
): Promise<GameInvite> {
  const declineReason = accept ? null : (normalizeDeclineReason(reason) ?? null);
  if (isLocalMode()) {
    const invites = demoInvites(viewer);
    const invite = invites.find((item) => item.id === inviteId);
    if (!invite) throw new Error('邀请不存在或已处理。');
    if (invite.inviteeId !== viewer.id) throw new Error('无权处理该邀请。');
    if (invite.status !== 'pending') throw new Error(invite.status === 'expired' ? '邀请已过期。' : '邀请已处理。');
    if (new Date(invite.expiresAt).getTime() <= Date.now()) {
      const expired = { ...invite, status: 'expired' as const, respondedAt: new Date().toISOString() };
      writeDemo(
        DEMO_INVITES_KEY,
        invites.map((item) => (item.id === inviteId ? expired : item)),
      );
      throw new Error('邀请已过期。');
    }
    if (accept) {
      const games = readDemo<Array<Record<string, unknown>>>(DEMO_GAMES_KEY) ?? [];
      const game = games.find((item) => item.id === invite.gameId);
      if (game && Array.isArray(game.registrations)) {
        const exists = (game.registrations as Array<{ playerId?: string }>).some((item) => item.playerId === viewer.id);
        if (!exists) {
          const nextRegistrations = [
            ...(game.registrations as Array<Record<string, unknown>>),
            {
              playerId: viewer.id,
              name: viewer.name,
              position: invite.position ?? 'flexible',
              positions: invite.position ? [invite.position] : ['flexible'],
            },
          ];
          const nextGame: Record<string, unknown> = { ...game, registrations: nextRegistrations };
          if (nextRegistrations.length >= Number(game.maxPlayers ?? 0)) nextGame.status = 'full';
          writeDemo(
            DEMO_GAMES_KEY,
            games.map((item) => (item.id === invite.gameId ? nextGame : item)),
          );
        }
      }
    }
    const updated: GameInvite = {
      ...invite,
      status: accept ? 'accepted' : 'declined',
      declineReason,
      respondedAt: new Date().toISOString(),
    };
    writeDemo(
      DEMO_INVITES_KEY,
      invites.map((item) => (item.id === inviteId ? updated : item)),
    );
    return updated;
  }
  if (!supabase) throw new Error('云端未配置');
  const { error } = await supabase.rpc('respond_game_invite', {
    p_invite_id: inviteId,
    p_accept: accept,
    p_reason: declineReason,
  });
  if (error) throw smartFillError(error, accept ? '接受邀请失败' : '拒绝邀请失败');
  const invite = await getGameInviteById(inviteId);
  if (!invite) throw new Error('邀请已处理，请刷新页面。');
  return invite;
}

/** 用于会话是否能继续正常聊天：好友关系之外，接受过球局邀请的一方也可以继续私信。 */
export async function listAcceptedInvitePeers(viewer: SessionUser): Promise<Set<string>> {
  if (isLocalMode()) {
    const store = readDemo<GameInvite[]>(DEMO_INVITES_KEY) ?? [];
    const ids = new Set<string>();
    for (const invite of store) {
      if (invite.status !== 'accepted') continue;
      if (invite.hostId === viewer.id) ids.add(invite.inviteeId);
      if (invite.inviteeId === viewer.id) ids.add(invite.hostId);
    }
    return ids;
  }
  if (!supabase) return new Set<string>();
  const { data, error } = await supabase
    .from('game_invites')
    .select('host_id,invitee_id')
    .eq('status', 'accepted')
    .or(`host_id.eq.${viewer.id},invitee_id.eq.${viewer.id}`)
    .limit(500);
  if (error) return new Set<string>();
  const ids = new Set<string>();
  for (const row of (data ?? []) as Array<{ host_id?: string; invitee_id?: string }>) {
    if (row.host_id === viewer.id && row.invitee_id) ids.add(row.invitee_id);
    if (row.invitee_id === viewer.id && row.host_id) ids.add(row.host_id);
  }
  return ids;
}

/** 球局房主查看自己在该球局发出的邀请。 */
export async function listGameInvitesForGame(viewer: SessionUser, gameId: string): Promise<GameInvite[]> {
  if (isLocalMode()) {
    return demoInvites(viewer)
      .filter((invite) => invite.gameId === gameId && invite.hostId === viewer.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('game_invites')
    .select(INVITE_COLUMNS)
    .eq('game_id', gameId)
    .eq('host_id', viewer.id)
    .order('created_at', { ascending: false });
  if (error) throw smartFillError(error, '球局邀请记录加载失败');
  return ((data ?? []) as unknown as RawInvite[]).map(mapGameInvite);
}

/** 撤回自己发出且尚未回复的邀请。 */
export async function cancelGameInvite(viewer: SessionUser, inviteId: string): Promise<GameInvite> {
  if (isLocalMode()) {
    const invites = demoInvites(viewer);
    const invite = invites.find((item) => item.id === inviteId);
    if (!invite) throw new Error('邀请不存在或已处理。');
    if (invite.hostId !== viewer.id) throw new Error('无权撤回该邀请。');
    if (invite.status !== 'pending') throw new Error('邀请已处理。');
    const updated: GameInvite = { ...invite, status: 'cancelled', respondedAt: new Date().toISOString() };
    writeDemo(
      DEMO_INVITES_KEY,
      invites.map((item) => (item.id === inviteId ? updated : item)),
    );
    return updated;
  }
  if (!supabase) throw new Error('云端未配置');
  const { error } = await supabase.rpc('cancel_game_invite', { p_invite_id: inviteId });
  if (error) throw smartFillError(error, '撤回邀请失败');
  const invite = await getGameInviteById(inviteId);
  if (!invite) throw new Error('邀请已撤回，请刷新页面。');
  return invite;
}

/** Header 球友提醒用：当前用户待回复且未过期的球局邀请数量。 */
export async function countPendingIncomingInvites(viewer: SessionUser): Promise<number> {
  if (isLocalMode()) {
    const now = Date.now();
    return demoInvites(viewer).filter(
      (invite) =>
        invite.inviteeId === viewer.id && invite.status === 'pending' && new Date(invite.expiresAt).getTime() > now,
    ).length;
  }
  if (!supabase) return 0;
  const { count, error } = await supabase
    .from('game_invites')
    .select('id', { count: 'exact', head: true })
    .eq('invitee_id', viewer.id)
    .eq('status', 'pending')
    .gt('expires_at', new Date().toISOString());
  if (error) return 0;
  return count ?? 0;
}

export function inviteTierLabel(tier: FillTier): string {
  return FILL_TIER_LABELS[tier];
}

export function inviteGameSummary(game: Game, suggestion: FillSuggestion): string {
  return `${game.title} · ${suggestion.candidate.nickname}`;
}
