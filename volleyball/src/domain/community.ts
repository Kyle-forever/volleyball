export const POST_TITLE_MIN = 2;
export const POST_TITLE_MAX = 80;
export const POST_BODY_MIN = 2;
export const POST_BODY_MAX = 2000;
export const COMMUNITY_COMMENT_MAX = 500;
export const COMMUNITY_MESSAGE_MAX = 500;
export const COMMUNITY_SEARCH_MAX = 24;
export const COMMUNITY_SEARCH_LIMIT = 12;
export const POST_SEARCH_MAX = 60;

export type FriendshipStatus = 'pending' | 'accepted';

export interface FriendshipEdge {
  requesterId: string;
  addresseeId: string;
  status: FriendshipStatus;
}

export type FriendshipState = 'none' | 'friends' | 'outgoing' | 'incoming';

export function validatePostInput(title: string, body: string): string | null {
  const cleanTitle = title.trim();
  const cleanBody = body.trim();
  if (cleanTitle.length < POST_TITLE_MIN) return `标题至少 ${POST_TITLE_MIN} 个字。`;
  if (cleanTitle.length > POST_TITLE_MAX) return `标题最多 ${POST_TITLE_MAX} 个字。`;
  if (cleanBody.length < POST_BODY_MIN) return `正文至少 ${POST_BODY_MIN} 个字。`;
  if (cleanBody.length > POST_BODY_MAX) return `正文最多 ${POST_BODY_MAX} 个字。`;
  return null;
}

export function validateCommunityComment(body: string): string | null {
  const clean = body.trim();
  if (!clean) return '评论区不能为空。';
  if (clean.length > COMMUNITY_COMMENT_MAX) return `评论最多 ${COMMUNITY_COMMENT_MAX} 个字。`;
  return null;
}

export function validateCommunityMessage(body: string): string | null {
  const clean = body.trim();
  if (!clean) return '私信内容不能为空。';
  if (clean.length > COMMUNITY_MESSAGE_MAX) return `私信最多 ${COMMUNITY_MESSAGE_MAX} 个字。`;
  return null;
}

export function normalizeCommunitySearch(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').slice(0, COMMUNITY_SEARCH_MAX);
}

export function validateCommunitySearch(raw: string): string | null {
  const query = normalizeCommunitySearch(raw);
  if (!query) return '请输入账户名或昵称。';
  if (query.length < 2) return '至少输入 2 个字符再搜索。';
  return null;
}

export function otherUserId(edge: FriendshipEdge, viewerId: string): string {
  return edge.requesterId === viewerId ? edge.addresseeId : edge.requesterId;
}

export function friendshipState(viewerId: string, targetId: string, edges: FriendshipEdge[]): FriendshipState {
  if (viewerId === targetId) return 'none';
  const edge = edges.find(
    (item) =>
      (item.requesterId === viewerId && item.addresseeId === targetId) ||
      (item.requesterId === targetId && item.addresseeId === viewerId),
  );
  if (!edge) return 'none';
  if (edge.status === 'accepted') return 'friends';
  return edge.requesterId === viewerId ? 'outgoing' : 'incoming';
}

export function escapePostgrestPattern(raw: string): string {
  return raw.replace(/[\\%_]/g, '\\$&');
}

export function normalizePostSearch(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').slice(0, POST_SEARCH_MAX);
}

export interface ForumPostFilterInput {
  authorId: string;
  title: string;
  body: string;
  author: { username: string; nickname: string };
}

export function filterForumPosts<T extends ForumPostFilterInput>(
  posts: T[],
  viewerId: string,
  options: { mine: boolean; query: string },
): T[] {
  const needle = normalizePostSearch(options.query).toLowerCase();
  return posts.filter((post) => {
    if (options.mine && post.authorId !== viewerId) return false;
    if (!needle) return true;
    return [post.title, post.body, post.author.username, post.author.nickname].some((value) =>
      value.toLowerCase().includes(needle),
    );
  });
}
