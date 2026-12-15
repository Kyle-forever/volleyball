import { describe, expect, it } from 'vitest';
import {
  COMMUNITY_COMMENT_MAX,
  escapePostgrestPattern,
  filterForumPosts,
  friendshipState,
  normalizeCommunitySearch,
  normalizePostSearch,
  otherUserId,
  validateCommunityComment,
  validateCommunityMessage,
  validateCommunitySearch,
  validatePostInput,
} from './community';

describe('community domain', () => {
  it('validates forum post lengths', () => {
    expect(validatePostInput(' ', '正文')).toContain('标题');
    expect(validatePostInput('标题', ' ')).toContain('正文');
    expect(validatePostInput('今晚约球', '七点东侧排球场')).toBeNull();
  });

  it('validates comment and private message bodies', () => {
    expect(validateCommunityComment('  ')).toContain('不能为空');
    expect(validateCommunityComment('x'.repeat(COMMUNITY_COMMENT_MAX + 1))).toContain('最多');
    expect(validateCommunityComment('一起打')).toBeNull();
    expect(validateCommunityMessage('  ')).toContain('不能为空');
    expect(validateCommunityMessage('来啦')).toBeNull();
  });

  it('normalizes and validates search terms', () => {
    expect(normalizeCommunitySearch('  lin   yi  ')).toBe('lin yi');
    expect(validateCommunitySearch(' ')).toContain('请输入');
    expect(validateCommunitySearch('a')).toContain('至少');
    expect(validateCommunitySearch('林一')).toBeNull();
    expect(escapePostgrestPattern('a%b_c\\')).toBe('a\\%b\\_c\\\\');
  });

  it('derives friendship state from both directions', () => {
    const edges = [
      { requesterId: 'me', addresseeId: 'lin', status: 'accepted' as const },
      { requesterId: 'me', addresseeId: 'mia', status: 'pending' as const },
      { requesterId: 'zhou', addresseeId: 'me', status: 'pending' as const },
    ];
    expect(friendshipState('me', 'lin', edges)).toBe('friends');
    expect(friendshipState('lin', 'me', edges)).toBe('friends');
    expect(friendshipState('me', 'mia', edges)).toBe('outgoing');
    expect(friendshipState('mia', 'me', edges)).toBe('incoming');
    expect(friendshipState('me', 'me', edges)).toBe('none');
    expect(friendshipState('me', 'stranger', edges)).toBe('none');
    expect(otherUserId(edges[2], 'me')).toBe('zhou');
  });

  it('filters posts by owner and keyword', () => {
    const posts = [
      {
        authorId: 'me',
        title: '今晚垫球训练',
        body: '东侧排球场见',
        author: { username: 'yaskarui', nickname: '亚斯卡鲁伊' },
      },
      {
        authorId: 'lin',
        title: '羽毛球拍推荐',
        body: '预算两百左右',
        author: { username: 'linyi', nickname: '林一' },
      },
    ];
    expect(normalizePostSearch('  垫球   训练  ')).toBe('垫球 训练');
    expect(filterForumPosts(posts, 'me', { mine: false, query: '' })).toHaveLength(2);
    expect(filterForumPosts(posts, 'me', { mine: true, query: '' })).toEqual([posts[0]]);
    expect(filterForumPosts(posts, 'me', { mine: false, query: '羽毛球' })).toEqual([posts[1]]);
    expect(filterForumPosts(posts, 'me', { mine: false, query: '林一' })).toEqual([posts[1]]);
    expect(filterForumPosts(posts, 'me', { mine: false, query: '不存在' })).toEqual([]);
  });
});
