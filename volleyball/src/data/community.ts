import {
  escapePostgrestPattern,
  friendshipState,
  normalizeCommunitySearch,
  otherUserId,
  validateCommunityComment,
  validateCommunityMessage,
  validateCommunitySearch,
  validatePostInput,
  type FriendshipEdge,
  type FriendshipState,
  type FriendshipStatus,
} from '../domain/community';
import { isSport, type SportId } from '../domain/sports';
import { normalizeProfilePositions, normalizeProfileSkill } from '../domain/profile';
import type { PositionId, SkillLevel } from '../domain/types';
import { dataMode, supabase, type SessionUser } from './games';
import {
  countPendingIncomingInvites,
  ensureDemoInviteSeed,
  getGameInvitesByIds,
  listAcceptedInvitePeers,
  type GameInvite,
} from './smartFill';

export interface CommunityUser {
  id: string;
  username: string;
  nickname: string;
  avatarUrl: string | null;
  skillLevel: string | null;
}

export interface PublicProfile {
  user: CommunityUser;
  coverUrl: string | null;
  skillLevel: SkillLevel;
  preferredPositions: PositionId[];
  acceptsGameInvites: boolean;
  hostedGames: number;
  joinedGames: number;
  forumPosts: number;
}

export interface ForumComment {
  id: string;
  postId: string;
  authorId: string;
  author: CommunityUser;
  body: string;
  createdAt: string;
}

export interface ForumPost {
  id: string;
  authorId: string;
  author: CommunityUser;
  sport: SportId | null;
  title: string;
  body: string;
  createdAt: string;
  updatedAt: string;
  comments: ForumComment[];
  likes: string[];
}

export interface FriendshipRecord extends FriendshipEdge {
  id: string;
  status: FriendshipStatus;
  createdAt: string;
}

export interface FriendshipLink extends FriendshipRecord {
  user: CommunityUser;
}

export interface FriendshipData {
  friends: FriendshipLink[];
  incoming: FriendshipLink[];
  outgoing: FriendshipLink[];
}

export interface UserSearchResult extends CommunityUser {
  state: FriendshipState;
  friendshipId: string | null;
}

export interface DirectMessage {
  id: string;
  senderId: string;
  recipientId: string;
  body: string;
  createdAt: string;
  readAt: string | null;
  kind: 'text' | 'game_invite';
  inviteId: string | null;
  invite?: GameInvite | null;
}

export interface Conversation {
  friend: CommunityUser;
  friendshipId: string;
  lastMessage: DirectMessage | null;
  unread: number;
  canChat: boolean;
}

export interface ForumNotification {
  id: string;
  postId: string;
  postTitle: string;
  actor: CommunityUser;
  body: string;
  createdAt: string;
  unread: boolean;
}

export interface CommunityBadges {
  comments: number;
  friendRequests: number;
  gameInvites: number;
}

interface RawCommunityUser {
  id?: string;
  username?: string | null;
  nickname?: string | null;
  avatar_url?: string | null;
  skill_level?: string | null;
}

interface RawPublicProfile extends RawCommunityUser {
  cover_url?: string | null;
  preferred_positions?: unknown;
  accepts_game_invites?: boolean | null;
}

interface RawForumComment {
  id: string;
  post_id: string;
  author_id: string;
  body: string;
  created_at: string;
  author?: RawCommunityUser | RawCommunityUser[] | null;
}

interface RawForumPost {
  id: string;
  author_id: string;
  sport: string | null;
  title: string;
  body: string;
  created_at: string;
  updated_at?: string | null;
  author?: RawCommunityUser | RawCommunityUser[] | null;
  forum_comments?: RawForumComment[] | null;
  forum_post_likes?: Array<{ user_id: string }> | null;
}

interface RawFriendship {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: string;
  created_at: string;
}

interface RawDirectMessage {
  id: string;
  sender_id: string;
  recipient_id: string;
  body: string;
  created_at: string;
  read_at: string | null;
  kind?: string | null;
  invite_id?: string | null;
}

const USER_COLUMNS = 'id,username,nickname,avatar_url,skill_level';
const COMMENT_COLUMNS = `id,post_id,author_id,body,created_at,author:profiles!forum_comments_author_id_fkey(${USER_COLUMNS})`;
const POST_COLUMNS = `id,author_id,sport,title,body,created_at,updated_at,author:profiles!forum_posts_author_id_fkey(${USER_COLUMNS}),forum_comments(${COMMENT_COLUMNS}),forum_post_likes(user_id)`;
const FRIENDSHIP_COLUMNS = 'id,requester_id,addressee_id,status,created_at';
const MESSAGE_COLUMNS = '*';

const DEMO_USERS_KEY = 'yqj-demo-community-users-v1';
const DEMO_FORUM_KEY = 'yqj-demo-forum-v1';
const DEMO_FRIENDS_KEY = 'yqj-demo-friendships-v1';
const DEMO_MESSAGES_KEY = 'yqj-demo-direct-messages-v1';
const DEMO_COMMENT_READ_PREFIX = 'yqj-demo-community-comment-read-v1:';
const DEMO_SEARCH_LIMIT = 12;

const DEMO_PEERS: CommunityUser[] = [
  { id: 'demo-lin', username: 'linyi', nickname: '林一', avatarUrl: null, skillLevel: 'casual' },
  { id: 'demo-mia', username: 'mia', nickname: 'Mia', avatarUrl: null, skillLevel: 'advanced' },
  { id: 'demo-zhou', username: 'zhouzhou', nickname: '周周', avatarUrl: null, skillLevel: 'newbie' },
  { id: 'demo-ze', username: 'aze', nickname: '阿泽', avatarUrl: null, skillLevel: 'casual' },
];

interface DemoSnapshot {
  self: CommunityUser;
  users: CommunityUser[];
  posts: ForumPost[];
  friends: FriendshipRecord[];
  messages: DirectMessage[];
}

function cloudClient() {
  return dataMode() === 'cloud' ? supabase : null;
}

function isoAgo(hours: number): string {
  return new Date(Date.now() - hours * 3_600_000).toISOString();
}

function unknownUser(id: string): CommunityUser {
  return { id, username: '球友', nickname: '球友', avatarUrl: null, skillLevel: null };
}

function viewerAsCommunity(viewer: SessionUser): CommunityUser {
  const username = viewer.username.trim() || '我';
  return {
    id: viewer.id,
    username,
    nickname: viewer.name.trim() || username,
    avatarUrl: viewer.avatarUrl ?? null,
    skillLevel: null,
  };
}

function readDemo<T>(key: string): T | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeDemo(key: string, value: unknown): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 存储空间不足或被禁用时，当前会话仍可继续使用数据（刷新后可能丢失演示数据）。
  }
}

function ensureDemoUsers(self: CommunityUser): CommunityUser[] {
  const stored = readDemo<CommunityUser[]>(DEMO_USERS_KEY);
  if (!stored || !Array.isArray(stored) || stored.length === 0) {
    const seeded = [self, ...DEMO_PEERS];
    writeDemo(DEMO_USERS_KEY, seeded);
    return seeded;
  }
  const users = stored.map((user) => (user.id === self.id ? { ...user, ...self } : user));
  if (!users.some((user) => user.id === self.id)) users.unshift(self);
  for (const peer of DEMO_PEERS) {
    if (!users.some((user) => user.id === peer.id)) users.push(peer);
  }
  writeDemo(DEMO_USERS_KEY, users);
  return users;
}

function seedDemoPosts(self: CommunityUser): ForumPost[] {
  const peers = new Map(DEMO_PEERS.map((peer) => [peer.id, peer]));
  const lin = peers.get('demo-lin') ?? unknownUser('demo-lin');
  const mia = peers.get('demo-mia') ?? unknownUser('demo-mia');
  const zhou = peers.get('demo-zhou') ?? unknownUser('demo-zhou');
  return [
    {
      id: 'demo-post-1',
      authorId: lin.id,
      author: lin,
      sport: 'volleyball',
      title: '沙河校区今晚 7 点有人一起垫球吗？',
      body: '想练练一传和垫球，场地在东侧排球场，水平不限，来了就能一起打。',
      createdAt: isoAgo(2),
      updatedAt: isoAgo(2),
      comments: [
        {
          id: 'demo-comment-1',
          postId: 'demo-post-1',
          authorId: mia.id,
          author: mia,
          body: '我七点半到，可以带两个球。',
          createdAt: isoAgo(1.5),
        },
      ],
      likes: [mia.id, zhou.id],
    },
    {
      id: 'demo-post-2',
      authorId: zhou.id,
      author: zhou,
      sport: 'badminton',
      title: '求推荐适合新手的羽毛球拍',
      body: '预算 200 左右，平时双打多一点，大家有什么耐打的拍子推荐？',
      createdAt: isoAgo(5),
      updatedAt: isoAgo(5),
      comments: [],
      likes: [lin.id],
    },
    {
      id: 'demo-post-3',
      authorId: self.id,
      author: self,
      sport: 'volleyball',
      title: '周末想约一场友谊赛',
      body: '我们这边有 6 个人，想找一支队伍周末打场友谊赛，地点可以商量。',
      createdAt: isoAgo(11),
      updatedAt: isoAgo(11),
      comments: [
        {
          id: 'demo-comment-3',
          postId: 'demo-post-3',
          authorId: lin.id,
          author: lin,
          body: '加我一个，周末有空。',
          createdAt: isoAgo(0.5),
        },
      ],
      likes: [],
    },
  ];
}

function ensureDemoPosts(self: CommunityUser): ForumPost[] {
  const stored = readDemo<ForumPost[]>(DEMO_FORUM_KEY);
  if (stored && Array.isArray(stored)) return stored;
  const seeded = seedDemoPosts(self);
  writeDemo(DEMO_FORUM_KEY, seeded);
  return seeded;
}

function hydrateDemoPosts(posts: ForumPost[], users: CommunityUser[]): ForumPost[] {
  const map = new Map(users.map((user) => [user.id, user]));
  return posts.map((post) => ({
    ...post,
    author: map.get(post.authorId) ?? post.author,
    comments: post.comments.map((comment) => ({
      ...comment,
      author: map.get(comment.authorId) ?? comment.author,
    })),
  }));
}

function ensureDemoFriends(selfId: string): FriendshipRecord[] {
  const stored = readDemo<FriendshipRecord[]>(DEMO_FRIENDS_KEY);
  if (stored && Array.isArray(stored)) return stored;
  const seeded: FriendshipRecord[] = [
    {
      id: 'demo-friend-1',
      requesterId: selfId,
      addresseeId: 'demo-lin',
      status: 'accepted',
      createdAt: isoAgo(72),
    },
    {
      id: 'demo-friend-2',
      requesterId: 'demo-mia',
      addresseeId: selfId,
      status: 'accepted',
      createdAt: isoAgo(48),
    },
    {
      id: 'demo-friend-3',
      requesterId: 'demo-zhou',
      addresseeId: selfId,
      status: 'pending',
      createdAt: isoAgo(3),
    },
    {
      id: 'demo-friend-4',
      requesterId: selfId,
      addresseeId: 'demo-ze',
      status: 'pending',
      createdAt: isoAgo(6),
    },
  ];
  writeDemo(DEMO_FRIENDS_KEY, seeded);
  return seeded;
}

function ensureDemoMessages(selfId: string): DirectMessage[] {
  const stored = readDemo<DirectMessage[]>(DEMO_MESSAGES_KEY);
  if (stored && Array.isArray(stored)) return stored;
  const seeded: DirectMessage[] = [
    {
      id: 'demo-message-1',
      senderId: 'demo-lin',
      recipientId: selfId,
      body: '今晚还缺人吗？',
      createdAt: isoAgo(0.4),
      readAt: null,
      kind: 'text',
      inviteId: null,
    },
    {
      id: 'demo-message-2',
      senderId: selfId,
      recipientId: 'demo-lin',
      body: '缺一个，七点东侧排球场见。',
      createdAt: isoAgo(0.3),
      readAt: isoAgo(0.25),
      kind: 'text',
      inviteId: null,
    },
    {
      id: 'demo-message-3',
      senderId: 'demo-mia',
      recipientId: selfId,
      body: '上次说的护膝链接发我一下～',
      createdAt: isoAgo(1.5),
      readAt: null,
      kind: 'text',
      inviteId: null,
    },
  ];
  writeDemo(DEMO_MESSAGES_KEY, seeded);
  return seeded;
}

function loadDemo(viewer: SessionUser): DemoSnapshot {
  const self = viewerAsCommunity(viewer);
  const users = ensureDemoUsers(self);
  const posts = hydrateDemoPosts(ensureDemoPosts(self), users);
  const friends = ensureDemoFriends(viewer.id);
  ensureDemoMessages(viewer.id);
  ensureDemoInviteSeed(viewer);
  const messages = (readDemo<DirectMessage[]>(DEMO_MESSAGES_KEY) ?? []).map(normalizeDemoMessage);
  return { self, users, posts, friends, messages };
}

function normalizeDemoMessage(message: DirectMessage): DirectMessage {
  return {
    ...message,
    kind: message.kind === 'game_invite' ? 'game_invite' : 'text',
    inviteId: message.inviteId ?? null,
  };
}

function asCommunityUser(raw: RawCommunityUser | RawCommunityUser[] | null | undefined): CommunityUser {
  const item = Array.isArray(raw) ? raw[0] : raw;
  if (!item) return unknownUser('');
  const username = item.username?.trim() || '球友';
  return {
    id: item.id ?? '',
    username,
    nickname: item.nickname?.trim() || username,
    avatarUrl: item.avatar_url ?? null,
    skillLevel: item.skill_level ?? null,
  };
}

function mapProfileRow(row: RawCommunityUser): CommunityUser {
  return asCommunityUser(row);
}

function mapForumComment(raw: RawForumComment): ForumComment {
  return {
    id: raw.id,
    postId: raw.post_id,
    authorId: raw.author_id,
    author: asCommunityUser(raw.author),
    body: raw.body,
    createdAt: raw.created_at,
  };
}

function mapForumPost(raw: RawForumPost): ForumPost {
  const comments = (raw.forum_comments ?? [])
    .map(mapForumComment)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return {
    id: raw.id,
    authorId: raw.author_id,
    author: asCommunityUser(raw.author),
    sport: isSport(raw.sport) ? raw.sport : null,
    title: raw.title,
    body: raw.body,
    createdAt: raw.created_at,
    updatedAt: raw.updated_at ?? raw.created_at,
    comments,
    likes: (raw.forum_post_likes ?? []).map((like) => like.user_id),
  };
}

function mapFriendship(raw: RawFriendship): FriendshipRecord {
  return {
    id: raw.id,
    requesterId: raw.requester_id,
    addresseeId: raw.addressee_id,
    status: raw.status === 'accepted' ? 'accepted' : 'pending',
    createdAt: raw.created_at,
  };
}

function mapDirectMessage(raw: RawDirectMessage): DirectMessage {
  return {
    id: raw.id,
    senderId: raw.sender_id,
    recipientId: raw.recipient_id,
    body: raw.body,
    createdAt: raw.created_at,
    readAt: raw.read_at,
    kind: raw.kind === 'game_invite' ? 'game_invite' : 'text',
    inviteId: raw.invite_id ?? null,
  };
}

async function attachInvites(messages: DirectMessage[]): Promise<DirectMessage[]> {
  const ids = Array.from(
    new Set(
      messages
        .filter((message) => message.kind === 'game_invite' && message.inviteId)
        .map((message) => message.inviteId as string),
    ),
  );
  if (ids.length === 0) return messages;
  try {
    const invites = await getGameInvitesByIds(ids);
    const byId = new Map(invites.map((invite) => [invite.id, invite]));
    return messages.map((message) => ({
      ...message,
      invite: message.inviteId ? (byId.get(message.inviteId) ?? null) : null,
    }));
  } catch {
    return messages;
  }
}

function communityError(
  error: { code?: string | null; message?: string | null } | null | undefined,
  fallback: string,
): Error {
  const code = error?.code ?? '';
  const message = error?.message ?? '';
  if (code === 'PGRST205' || code === '42P01') {
    return new Error('社区功能尚未启用：请先在 Supabase SQL Editor 执行 202612150010_community.sql。');
  }
  if (code === '23505') return new Error('记录已存在，请刷新后重试。');
  if (code === '42501' || /row-level security/i.test(message)) {
    return new Error('当前操作没有权限，请刷新后重试。');
  }
  if (code === '23503') return new Error('账户资料尚未同步，请刷新页面后重试。');
  return new Error(message ? `${fallback}：${message}` : fallback);
}

function buildFriendshipData(records: FriendshipRecord[], profiles: CommunityUser[], viewerId: string): FriendshipData {
  const profilesById = new Map(profiles.map((profile) => [profile.id, profile]));
  const links: FriendshipLink[] = records
    .map((record) => ({
      ...record,
      user: profilesById.get(otherUserId(record, viewerId)) ?? unknownUser(otherUserId(record, viewerId)),
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return {
    friends: links.filter((link) => link.status === 'accepted'),
    incoming: links.filter((link) => link.status === 'pending' && link.addresseeId === viewerId),
    outgoing: links.filter((link) => link.status === 'pending' && link.requesterId === viewerId),
  };
}

function buildConversations(
  viewerId: string,
  friends: FriendshipLink[],
  messages: DirectMessage[],
  extraProfiles: CommunityUser[] = [],
  acceptedInvitePeers: Set<string> = new Set(),
): Conversation[] {
  const latestByPeer = new Map<string, DirectMessage>();
  const friendByPeer = new Map(friends.map((friend) => [friend.user.id, friend]));
  const profileByPeer = new Map(extraProfiles.map((user) => [user.id, user]));
  for (const message of messages) {
    const peer = message.senderId === viewerId ? message.recipientId : message.senderId;
    if (!latestByPeer.has(peer)) latestByPeer.set(peer, message);
  }
  const peerIds = new Set<string>([...friendByPeer.keys(), ...latestByPeer.keys()]);
  return Array.from(peerIds)
    .map((peerId) => {
      const friendship = friendByPeer.get(peerId);
      const friend = friendship?.user ?? profileByPeer.get(peerId) ?? unknownUser(peerId);
      const lastMessage = latestByPeer.get(peerId) ?? null;
      const unread = messages.filter(
        (message) => message.recipientId === viewerId && message.senderId === peerId && message.readAt === null,
      ).length;
      return {
        friend,
        friendshipId: friendship?.id ?? '',
        lastMessage,
        unread,
        canChat: Boolean(friendship) || acceptedInvitePeers.has(peerId),
      };
    })
    .sort((a, b) => {
      const aTime = a.lastMessage?.createdAt ?? '';
      const bTime = b.lastMessage?.createdAt ?? '';
      if (aTime !== bTime) return bTime.localeCompare(aTime);
      return a.friend.nickname.localeCompare(b.friend.nickname, 'zh-CN');
    });
}

function searchDemoUsers(viewer: SessionUser, query: string): UserSearchResult[] {
  const snapshot = loadDemo(viewer);
  const needle = query.toLowerCase();
  return snapshot.users
    .filter(
      (user) =>
        user.id !== viewer.id &&
        (user.username.toLowerCase().includes(needle) || user.nickname.toLowerCase().includes(needle)),
    )
    .slice(0, DEMO_SEARCH_LIMIT)
    .map((user) => {
      const edge = snapshot.friends.find(
        (item) =>
          (item.requesterId === viewer.id && item.addresseeId === user.id) ||
          (item.requesterId === user.id && item.addresseeId === viewer.id),
      );
      return {
        ...user,
        state: friendshipState(viewer.id, user.id, snapshot.friends),
        friendshipId: edge?.id ?? null,
      };
    });
}

function demoListForumPosts(viewer: SessionUser): ForumPost[] {
  return loadDemo(viewer)
    .posts.slice()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function demoCreateForumPost(viewer: SessionUser, sport: SportId, title: string, body: string): void {
  const snapshot = loadDemo(viewer);
  const now = new Date().toISOString();
  const post: ForumPost = {
    id: `demo-post-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    authorId: viewer.id,
    author: snapshot.self,
    sport,
    title: title.trim(),
    body: body.trim(),
    createdAt: now,
    updatedAt: now,
    comments: [],
    likes: [],
  };
  writeDemo(DEMO_FORUM_KEY, [post, ...snapshot.posts]);
}

function demoDeleteForumPost(viewer: SessionUser, postId: string): void {
  const snapshot = loadDemo(viewer);
  const post = snapshot.posts.find((item) => item.id === postId);
  if (!post) throw new Error('帖子不存在或已删除。');
  if (post.authorId !== viewer.id) throw new Error('只能删除自己的帖子。');
  writeDemo(
    DEMO_FORUM_KEY,
    snapshot.posts.filter((item) => item.id !== postId),
  );
}

function demoAddForumComment(viewer: SessionUser, postId: string, body: string): void {
  const snapshot = loadDemo(viewer);
  if (!snapshot.posts.some((post) => post.id === postId)) throw new Error('帖子不存在或已删除。');
  const comment: ForumComment = {
    id: `demo-comment-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    postId,
    authorId: viewer.id,
    author: snapshot.self,
    body: body.trim(),
    createdAt: new Date().toISOString(),
  };
  writeDemo(
    DEMO_FORUM_KEY,
    snapshot.posts.map((post) => (post.id === postId ? { ...post, comments: [...post.comments, comment] } : post)),
  );
}

function demoDeleteForumComment(viewer: SessionUser, commentId: string): void {
  const snapshot = loadDemo(viewer);
  const parent = snapshot.posts.find((post) => post.comments.some((comment) => comment.id === commentId));
  const comment = parent?.comments.find((item) => item.id === commentId);
  if (!parent || !comment) throw new Error('评论不存在或已删除。');
  if (comment.authorId !== viewer.id) throw new Error('只能删除自己的评论。');
  writeDemo(
    DEMO_FORUM_KEY,
    snapshot.posts.map((post) =>
      post.id === parent.id ? { ...post, comments: post.comments.filter((item) => item.id !== commentId) } : post,
    ),
  );
}

function demoSetForumLike(viewer: SessionUser, postId: string, liked: boolean): void {
  const snapshot = loadDemo(viewer);
  const post = snapshot.posts.find((item) => item.id === postId);
  if (!post) throw new Error('帖子不存在或已删除。');
  const likes = liked ? Array.from(new Set([...post.likes, viewer.id])) : post.likes.filter((id) => id !== viewer.id);
  writeDemo(
    DEMO_FORUM_KEY,
    snapshot.posts.map((item) => (item.id === postId ? { ...item, likes } : item)),
  );
}

function demoListFriendships(viewer: SessionUser): FriendshipData {
  const snapshot = loadDemo(viewer);
  const profileIds = snapshot.friends.map((record) => otherUserId(record, viewer.id));
  const profiles = snapshot.users.filter((user) => profileIds.includes(user.id));
  return buildFriendshipData(snapshot.friends, profiles, viewer.id);
}

function demoSendFriendRequest(viewer: SessionUser, targetId: string): void {
  if (viewer.id === targetId) throw new Error('不能添加自己为好友。');
  const snapshot = loadDemo(viewer);
  if (!snapshot.users.some((user) => user.id === targetId)) throw new Error('找不到该球友。');
  const existing = snapshot.friends.find(
    (item) =>
      (item.requesterId === viewer.id && item.addresseeId === targetId) ||
      (item.requesterId === targetId && item.addresseeId === viewer.id),
  );
  if (existing) {
    if (existing.status === 'accepted') throw new Error('你们已经是好友了。');
    if (existing.requesterId === viewer.id) throw new Error('好友申请已发送，等待对方通过。');
    writeDemo(
      DEMO_FRIENDS_KEY,
      snapshot.friends.map((item) => (item.id === existing.id ? { ...item, status: 'accepted' } : item)),
    );
    return;
  }
  writeDemo(DEMO_FRIENDS_KEY, [
    {
      id: `demo-friend-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      requesterId: viewer.id,
      addresseeId: targetId,
      status: 'pending',
      createdAt: new Date().toISOString(),
    },
    ...snapshot.friends,
  ]);
}

function demoRespondFriendRequest(viewer: SessionUser, friendshipId: string, accept: boolean): void {
  const snapshot = loadDemo(viewer);
  const record = snapshot.friends.find((item) => item.id === friendshipId);
  if (!record || record.addresseeId !== viewer.id || record.status !== 'pending') {
    throw new Error('好友申请不存在或已处理。');
  }
  writeDemo(
    DEMO_FRIENDS_KEY,
    accept
      ? snapshot.friends.map((item) => (item.id === friendshipId ? { ...item, status: 'accepted' } : item))
      : snapshot.friends.filter((item) => item.id !== friendshipId),
  );
}

function demoRemoveFriendship(viewer: SessionUser, friendshipId: string): void {
  const snapshot = loadDemo(viewer);
  const record = snapshot.friends.find((item) => item.id === friendshipId);
  if (!record || (record.requesterId !== viewer.id && record.addresseeId !== viewer.id)) {
    throw new Error('关系不存在或已处理。');
  }
  writeDemo(
    DEMO_FRIENDS_KEY,
    snapshot.friends.filter((item) => item.id !== friendshipId),
  );
}

function demoListDirectMessages(viewer: SessionUser, peerId: string): DirectMessage[] {
  return loadDemo(viewer)
    .messages.filter(
      (message) =>
        (message.senderId === viewer.id && message.recipientId === peerId) ||
        (message.senderId === peerId && message.recipientId === viewer.id),
    )
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .slice(-300);
}

function demoAcceptedInvitePeers(viewer: SessionUser): Set<string> {
  const invites = readDemo<GameInvite[]>('yqj-demo-game-invites-v1') ?? [];
  const ids = new Set<string>();
  for (const invite of invites) {
    if (invite.status !== 'accepted') continue;
    if (invite.hostId === viewer.id) ids.add(invite.inviteeId);
    if (invite.inviteeId === viewer.id) ids.add(invite.hostId);
  }
  return ids;
}

function demoSendDirectMessage(viewer: SessionUser, peerId: string, body: string): DirectMessage {
  const snapshot = loadDemo(viewer);
  const isFriend = snapshot.friends.some(
    (item) =>
      item.status === 'accepted' &&
      ((item.requesterId === viewer.id && item.addresseeId === peerId) ||
        (item.requesterId === peerId && item.addresseeId === viewer.id)),
  );
  if (!isFriend && !demoAcceptedInvitePeers(viewer).has(peerId)) {
    throw new Error('只有互为好友或接受过球局邀请才能发送私信。');
  }
  const message: DirectMessage = {
    id: `demo-message-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    senderId: viewer.id,
    recipientId: peerId,
    body: body.trim(),
    createdAt: new Date().toISOString(),
    readAt: null,
    kind: 'text',
    inviteId: null,
  };
  writeDemo(DEMO_MESSAGES_KEY, [...snapshot.messages, message]);
  return message;
}

function demoMarkConversationRead(viewer: SessionUser, peerId: string): void {
  const snapshot = loadDemo(viewer);
  const now = new Date().toISOString();
  const changed = snapshot.messages.some(
    (message) => message.recipientId === viewer.id && message.senderId === peerId && message.readAt === null,
  );
  if (!changed) return;
  writeDemo(
    DEMO_MESSAGES_KEY,
    snapshot.messages.map((message) =>
      message.recipientId === viewer.id && message.senderId === peerId && message.readAt === null
        ? { ...message, readAt: now }
        : message,
    ),
  );
}

function demoCommentReadKey(viewerId: string): string {
  return `${DEMO_COMMENT_READ_PREFIX}${viewerId}`;
}

function demoListForumNotifications(viewer: SessionUser): ForumNotification[] {
  const snapshot = loadDemo(viewer);
  const lastRead = readDemo<string>(demoCommentReadKey(viewer.id));
  return snapshot.posts
    .filter((post) => post.authorId === viewer.id)
    .flatMap((post) =>
      post.comments
        .filter((comment) => comment.authorId !== viewer.id)
        .map((comment) => ({
          id: comment.id,
          postId: post.id,
          postTitle: post.title,
          actor: comment.author,
          body: comment.body,
          createdAt: comment.createdAt,
          unread: !lastRead || comment.createdAt > lastRead,
        })),
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function demoMarkForumNotificationsRead(viewer: SessionUser): void {
  writeDemo(demoCommentReadKey(viewer.id), new Date().toISOString());
}

function notificationError(
  error: { code?: string | null; message?: string | null } | null | undefined,
  fallback: string,
): Error {
  if (error?.code === 'PGRST205' || error?.code === '42P01') {
    return new Error(
      '消息提醒功能尚未启用：请先在 Supabase SQL Editor 执行 202612150011_community_notifications.sql。',
    );
  }
  return communityError(error, fallback);
}

export async function listForumPosts(viewer: SessionUser): Promise<ForumPost[]> {
  const client = cloudClient();
  if (!client) return demoListForumPosts(viewer);
  const { data, error } = await client
    .from('forum_posts')
    .select(POST_COLUMNS)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw communityError(error, '帖子加载失败');
  return ((data ?? []) as unknown as RawForumPost[]).map(mapForumPost);
}

export async function listForumNotifications(viewer: SessionUser): Promise<ForumNotification[]> {
  const client = cloudClient();
  if (!client) return demoListForumNotifications(viewer);
  const [postsResult, readResult] = await Promise.all([
    client
      .from('forum_posts')
      .select(POST_COLUMNS)
      .eq('author_id', viewer.id)
      .order('created_at', { ascending: false })
      .limit(100),
    client.from('community_comment_reads').select('last_read_at').eq('user_id', viewer.id).maybeSingle(),
  ]);
  if (postsResult.error) throw communityError(postsResult.error, '评论消息加载失败');
  if (readResult.error) throw notificationError(readResult.error, '评论消息加载失败');
  const lastRead = (readResult.data as { last_read_at?: string | null } | null)?.last_read_at ?? null;
  return ((postsResult.data ?? []) as unknown as RawForumPost[])
    .flatMap((raw) => {
      const post = mapForumPost(raw);
      return post.comments
        .filter((comment) => comment.authorId !== viewer.id)
        .map((comment) => ({
          id: comment.id,
          postId: post.id,
          postTitle: post.title,
          actor: comment.author,
          body: comment.body,
          createdAt: comment.createdAt,
          unread: !lastRead || comment.createdAt > lastRead,
        }));
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 30);
}

export async function markForumNotificationsRead(viewer: SessionUser): Promise<void> {
  const client = cloudClient();
  if (!client) {
    demoMarkForumNotificationsRead(viewer);
    return;
  }
  const now = new Date().toISOString();
  const { error } = await client
    .from('community_comment_reads')
    .upsert({ user_id: viewer.id, last_read_at: now, updated_at: now }, { onConflict: 'user_id' });
  if (error) throw notificationError(error, '更新消息状态失败');
}

export async function getCommunityBadges(viewer: SessionUser): Promise<CommunityBadges> {
  let comments: number;
  try {
    const notifications = await listForumNotifications(viewer);
    comments = notifications.filter((notification) => notification.unread).length;
  } catch {
    comments = 0;
  }

  let friendRequests: number;
  try {
    const client = cloudClient();
    if (!client) {
      friendRequests = loadDemo(viewer).friends.filter(
        (record) => record.status === 'pending' && record.addresseeId === viewer.id,
      ).length;
    } else {
      const records = await cloudFriendshipRecords(client, viewer.id);
      friendRequests = records.filter(
        (record) => record.status === 'pending' && record.addresseeId === viewer.id,
      ).length;
    }
  } catch {
    friendRequests = 0;
  }
  let gameInvites: number;
  try {
    gameInvites = await countPendingIncomingInvites(viewer);
  } catch {
    gameInvites = 0;
  }
  return { comments, friendRequests, gameInvites };
}

export async function createForumPost(viewer: SessionUser, sport: SportId, title: string, body: string): Promise<void> {
  const invalid = validatePostInput(title, body);
  if (invalid) throw new Error(invalid);
  const client = cloudClient();
  if (!client) {
    demoCreateForumPost(viewer, sport, title, body);
    return;
  }
  const { error } = await client.from('forum_posts').insert({
    author_id: viewer.id,
    sport,
    title: title.trim(),
    body: body.trim(),
  });
  if (error) throw communityError(error, '发布帖子失败');
}

export async function deleteForumPost(viewer: SessionUser, postId: string): Promise<void> {
  const client = cloudClient();
  if (!client) {
    demoDeleteForumPost(viewer, postId);
    return;
  }
  const { data, error } = await client
    .from('forum_posts')
    .delete()
    .eq('id', postId)
    .eq('author_id', viewer.id)
    .select('id');
  if (error) throw communityError(error, '删除帖子失败');
  if (!data || data.length === 0) throw new Error('只能删除自己的帖子。');
}

export async function addForumComment(viewer: SessionUser, postId: string, body: string): Promise<void> {
  const invalid = validateCommunityComment(body);
  if (invalid) throw new Error(invalid);
  const client = cloudClient();
  if (!client) {
    demoAddForumComment(viewer, postId, body);
    return;
  }
  const { error } = await client.from('forum_comments').insert({
    post_id: postId,
    author_id: viewer.id,
    body: body.trim(),
  });
  if (error) throw communityError(error, '发布评论失败');
}

export async function deleteForumComment(viewer: SessionUser, commentId: string): Promise<void> {
  const client = cloudClient();
  if (!client) {
    demoDeleteForumComment(viewer, commentId);
    return;
  }
  const { data, error } = await client
    .from('forum_comments')
    .delete()
    .eq('id', commentId)
    .eq('author_id', viewer.id)
    .select('id');
  if (error) throw communityError(error, '删除评论失败');
  if (!data || data.length === 0) throw new Error('只能删除自己的评论。');
}

export async function setForumLike(viewer: SessionUser, postId: string, liked: boolean): Promise<void> {
  const client = cloudClient();
  if (!client) {
    demoSetForumLike(viewer, postId, liked);
    return;
  }
  const result = liked
    ? await client
        .from('forum_post_likes')
        .upsert({ post_id: postId, user_id: viewer.id }, { onConflict: 'post_id,user_id', ignoreDuplicates: true })
    : await client.from('forum_post_likes').delete().eq('post_id', postId).eq('user_id', viewer.id);
  if (result.error) throw communityError(result.error, '点赞操作失败');
}

async function cloudProfilesByIds(
  client: NonNullable<ReturnType<typeof cloudClient>>,
  ids: string[],
): Promise<CommunityUser[]> {
  const uniqueIds = Array.from(new Set(ids)).filter(Boolean);
  if (uniqueIds.length === 0) return [];
  const { data, error } = await client.from('profiles').select(USER_COLUMNS).in('id', uniqueIds);
  if (error) throw communityError(error, '球友资料加载失败');
  return ((data ?? []) as unknown as RawCommunityUser[]).map(mapProfileRow);
}

async function cloudFriendshipRecords(
  client: NonNullable<ReturnType<typeof cloudClient>>,
  viewerId: string,
): Promise<FriendshipRecord[]> {
  const { data, error } = await client
    .from('friendships')
    .select(FRIENDSHIP_COLUMNS)
    .or(`requester_id.eq.${viewerId},addressee_id.eq.${viewerId}`)
    .order('created_at', { ascending: false });
  if (error) throw communityError(error, '好友列表加载失败');
  return ((data ?? []) as unknown as RawFriendship[]).map(mapFriendship);
}

export async function listFriendships(viewer: SessionUser): Promise<FriendshipData> {
  const client = cloudClient();
  if (!client) return demoListFriendships(viewer);
  const records = await cloudFriendshipRecords(client, viewer.id);
  const profiles = await cloudProfilesByIds(
    client,
    records.map((record) => otherUserId(record, viewer.id)),
  );
  return buildFriendshipData(records, profiles, viewer.id);
}

export async function searchCommunityUsers(viewer: SessionUser, rawQuery: string): Promise<UserSearchResult[]> {
  const invalid = validateCommunitySearch(rawQuery);
  if (invalid) throw new Error(invalid);
  const query = normalizeCommunitySearch(rawQuery);
  const client = cloudClient();
  if (!client) return searchDemoUsers(viewer, query);
  const pattern = `%${escapePostgrestPattern(query)}%`;
  const [byUsername, byNickname] = await Promise.all([
    client.from('profiles').select(USER_COLUMNS).ilike('username', pattern).neq('id', viewer.id).limit(24),
    client.from('profiles').select(USER_COLUMNS).ilike('nickname', pattern).neq('id', viewer.id).limit(24),
  ]);
  if (byUsername.error) throw communityError(byUsername.error, '搜索球友失败');
  if (byNickname.error) throw communityError(byNickname.error, '搜索球友失败');
  const merged = new Map<string, CommunityUser>();
  for (const row of [
    ...((byUsername.data ?? []) as unknown as RawCommunityUser[]),
    ...((byNickname.data ?? []) as unknown as RawCommunityUser[]),
  ]) {
    const profile = mapProfileRow(row);
    if (profile.id && !merged.has(profile.id)) merged.set(profile.id, profile);
  }
  const records = await cloudFriendshipRecords(client, viewer.id);
  return Array.from(merged.values())
    .slice(0, DEMO_SEARCH_LIMIT)
    .map((user) => {
      const edge = records.find(
        (item) =>
          (item.requesterId === viewer.id && item.addresseeId === user.id) ||
          (item.requesterId === user.id && item.addresseeId === viewer.id),
      );
      return {
        ...user,
        state: friendshipState(viewer.id, user.id, records),
        friendshipId: edge?.id ?? null,
      };
    });
}

export async function sendFriendRequest(viewer: SessionUser, targetId: string): Promise<void> {
  if (viewer.id === targetId) throw new Error('不能添加自己为好友。');
  const client = cloudClient();
  if (!client) {
    demoSendFriendRequest(viewer, targetId);
    return;
  }
  const existingResult = await client
    .from('friendships')
    .select(FRIENDSHIP_COLUMNS)
    .or(
      `and(requester_id.eq.${viewer.id},addressee_id.eq.${targetId}),and(requester_id.eq.${targetId},addressee_id.eq.${viewer.id})`,
    )
    .maybeSingle();
  if (existingResult.error) throw communityError(existingResult.error, '添加好友失败');
  if (existingResult.data) {
    const existing = mapFriendship(existingResult.data as unknown as RawFriendship);
    if (existing.status === 'accepted') throw new Error('你们已经是好友了。');
    if (existing.requesterId === viewer.id) throw new Error('好友申请已发送，等待对方通过。');
    const { error } = await client
      .from('friendships')
      .update({ status: 'accepted', responded_at: new Date().toISOString() })
      .eq('id', existing.id)
      .eq('addressee_id', viewer.id)
      .eq('status', 'pending');
    if (error) throw communityError(error, '添加好友失败');
    return;
  }
  const { error } = await client.from('friendships').insert({
    requester_id: viewer.id,
    addressee_id: targetId,
    status: 'pending',
  });
  if (error) {
    if (error.code === '23505') throw new Error('好友申请已发送，等待对方通过。');
    throw communityError(error, '添加好友失败');
  }
}

export async function respondFriendRequest(viewer: SessionUser, friendshipId: string, accept: boolean): Promise<void> {
  const client = cloudClient();
  if (!client) {
    demoRespondFriendRequest(viewer, friendshipId, accept);
    return;
  }
  if (accept) {
    const { data, error } = await client
      .from('friendships')
      .update({ status: 'accepted', responded_at: new Date().toISOString() })
      .eq('id', friendshipId)
      .eq('addressee_id', viewer.id)
      .eq('status', 'pending')
      .select('id');
    if (error) throw communityError(error, '处理好友申请失败');
    if (!data || data.length === 0) throw new Error('好友申请不存在或已处理。');
    return;
  }
  const { data, error } = await client
    .from('friendships')
    .delete()
    .eq('id', friendshipId)
    .eq('addressee_id', viewer.id)
    .select('id');
  if (error) throw communityError(error, '处理好友申请失败');
  if (!data || data.length === 0) throw new Error('好友申请不存在或已处理。');
}

export async function removeFriendship(viewer: SessionUser, friendshipId: string): Promise<void> {
  const client = cloudClient();
  if (!client) {
    demoRemoveFriendship(viewer, friendshipId);
    return;
  }
  const { data, error } = await client.from('friendships').delete().eq('id', friendshipId).select('id');
  if (error) throw communityError(error, '移除好友失败');
  if (!data || data.length === 0) throw new Error('关系不存在或已处理。');
}

export async function listConversations(viewer: SessionUser): Promise<Conversation[]> {
  const client = cloudClient();
  if (!client) {
    const snapshot = loadDemo(viewer);
    const data = demoListFriendships(viewer);
    const messages = snapshot.messages.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return buildConversations(viewer.id, data.friends, messages, snapshot.users, await listAcceptedInvitePeers(viewer));
  }
  const friendships = await listFriendships(viewer);
  const { data, error } = await client
    .from('direct_messages')
    .select(MESSAGE_COLUMNS)
    .or(`sender_id.eq.${viewer.id},recipient_id.eq.${viewer.id}`)
    .order('created_at', { ascending: false })
    .limit(500);
  if (error) throw communityError(error, '私信加载失败');
  const messages = await attachInvites(((data ?? []) as unknown as RawDirectMessage[]).map(mapDirectMessage));
  const friendIds = new Set(friendships.friends.map((friend) => friend.user.id));
  const missingPeerIds = Array.from(
    new Set(
      messages
        .map((message) => (message.senderId === viewer.id ? message.recipientId : message.senderId))
        .filter((peerId) => !friendIds.has(peerId)),
    ),
  );
  let extraProfiles: CommunityUser[] = [];
  if (missingPeerIds.length > 0) {
    const { data: profileData } = await client.from('profiles').select(USER_COLUMNS).in('id', missingPeerIds);
    extraProfiles = ((profileData ?? []) as unknown as RawCommunityUser[]).map(mapProfileRow);
  }
  return buildConversations(
    viewer.id,
    friendships.friends,
    messages,
    extraProfiles,
    await listAcceptedInvitePeers(viewer),
  );
}

export async function listDirectMessages(viewer: SessionUser, peerId: string): Promise<DirectMessage[]> {
  const client = cloudClient();
  if (!client) return attachInvites(demoListDirectMessages(viewer, peerId));
  const { data, error } = await client
    .from('direct_messages')
    .select(MESSAGE_COLUMNS)
    .or(
      `and(sender_id.eq.${viewer.id},recipient_id.eq.${peerId}),and(sender_id.eq.${peerId},recipient_id.eq.${viewer.id})`,
    )
    .order('created_at', { ascending: true })
    .limit(300);
  if (error) throw communityError(error, '私信加载失败');
  return attachInvites(((data ?? []) as unknown as RawDirectMessage[]).map(mapDirectMessage));
}

export async function sendDirectMessage(viewer: SessionUser, peerId: string, body: string): Promise<DirectMessage> {
  const invalid = validateCommunityMessage(body);
  if (invalid) throw new Error(invalid);
  const client = cloudClient();
  if (!client) return demoSendDirectMessage(viewer, peerId, body);
  const { data, error } = await client
    .from('direct_messages')
    .insert({
      sender_id: viewer.id,
      recipient_id: peerId,
      body: body.trim(),
    })
    .select(MESSAGE_COLUMNS)
    .single();
  if (error) {
    if (error.code === 'PGRST205' || error.code === '42P01') {
      throw communityError(error, '发送私信失败');
    }
    if (error.code === '42501' || /row-level security/i.test(error.message)) {
      throw new Error('只有互为好友或接受过球局邀请才能发送私信。');
    }
    throw communityError(error, '发送私信失败');
  }
  if (!data) throw new Error('发送私信失败，请重试。');
  return mapDirectMessage(data as unknown as RawDirectMessage);
}

export async function markConversationRead(viewer: SessionUser, peerId: string): Promise<void> {
  const client = cloudClient();
  if (!client) {
    demoMarkConversationRead(viewer, peerId);
    return;
  }
  const { error } = await client
    .from('direct_messages')
    .update({ read_at: new Date().toISOString() })
    .eq('sender_id', peerId)
    .eq('recipient_id', viewer.id)
    .is('read_at', null);
  if (error) throw communityError(error, '更新已读状态失败');
}

const DEMO_PEER_POSITIONS: Record<string, PositionId[]> = {
  'demo-lin': ['receiver', 'libero'],
  'demo-mia': ['setter', 'outside'],
  'demo-zhou': ['outside', 'flexible'],
  'demo-ze': ['middle', 'opposite'],
};

function demoPublicProfile(viewer: SessionUser, targetId: string): PublicProfile {
  const snapshot = loadDemo(viewer);
  const target = snapshot.users.find((item) => item.id === targetId);
  if (!target) throw new Error('找不到该球友。');
  const games =
    readDemo<Array<{ hostId?: string | null; registrations?: Array<{ playerId?: string }> }>>('yqj-demo-games-v1') ??
    [];
  return {
    user: target,
    coverUrl: null,
    skillLevel: normalizeProfileSkill(target.skillLevel),
    preferredPositions: DEMO_PEER_POSITIONS[targetId] ?? [],
    acceptsGameInvites: true,
    hostedGames: games.filter((game) => game.hostId === targetId).length,
    joinedGames: games.filter((game) =>
      (game.registrations ?? []).some((registration) => registration.playerId === targetId),
    ).length,
    forumPosts: snapshot.posts.filter((post) => post.authorId === targetId).length,
  };
}

/** 读取球友公开主页：不返回可约时段等只属于本人的隐私设置。 */
export async function getPublicProfile(viewer: SessionUser, targetId: string): Promise<PublicProfile> {
  const client = cloudClient();
  if (!client) return demoPublicProfile(viewer, targetId);
  const [profileResult, hostedResult, joinedResult, postsResult] = await Promise.all([
    client
      .from('profiles')
      .select('id,username,nickname,avatar_url,skill_level,cover_url,preferred_positions,accepts_game_invites')
      .eq('id', targetId)
      .maybeSingle(),
    client
      .from('games')
      .select('id', { count: 'exact', head: true })
      .eq('host_id', targetId)
      .neq('status', 'cancelled'),
    client.from('registrations').select('game_id', { count: 'exact', head: true }).eq('player_id', targetId),
    client.from('forum_posts').select('id', { count: 'exact', head: true }).eq('author_id', targetId),
  ]);
  if (profileResult.error) throw communityError(profileResult.error, '球友主页加载失败');
  if (hostedResult.error) throw communityError(hostedResult.error, '球友主页加载失败');
  if (joinedResult.error) throw communityError(joinedResult.error, '球友主页加载失败');
  if (postsResult.error) throw communityError(postsResult.error, '球友主页加载失败');
  if (!profileResult.data) throw new Error('找不到该球友。');
  const row = profileResult.data as unknown as RawPublicProfile;
  return {
    user: mapProfileRow(row),
    coverUrl: typeof row.cover_url === 'string' && row.cover_url.trim() ? row.cover_url : null,
    skillLevel: normalizeProfileSkill(row.skill_level),
    preferredPositions: normalizeProfilePositions(row.preferred_positions),
    acceptsGameInvites: Boolean(row.accepts_game_invites),
    hostedGames: hostedResult.count ?? 0,
    joinedGames: joinedResult.count ?? 0,
    forumPosts: postsResult.count ?? 0,
  };
}
