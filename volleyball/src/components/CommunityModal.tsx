import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  COMMUNITY_COMMENT_MAX,
  COMMUNITY_MESSAGE_MAX,
  POST_BODY_MAX,
  POST_SEARCH_MAX,
  POST_TITLE_MAX,
  filterForumPosts,
  normalizePostSearch,
  validateCommunityComment,
  validateCommunityMessage,
  validateCommunitySearch,
  validatePostInput,
} from '../domain/community';
import { SPORTS, type SportId } from '../domain/sports';
import { SKILL_LABELS, type SkillLevel } from '../domain/types';
import {
  addForumComment,
  createForumPost,
  deleteForumComment,
  deleteForumPost,
  listConversations,
  listDirectMessages,
  listForumNotifications,
  listForumPosts,
  listFriendships,
  markConversationRead,
  markForumNotificationsRead,
  removeFriendship,
  respondFriendRequest,
  searchCommunityUsers,
  sendDirectMessage,
  sendFriendRequest,
  setForumLike,
  type CommunityUser,
  type Conversation,
  type DirectMessage,
  type ForumPost,
  type ForumNotification,
  type FriendshipData,
  type UserSearchResult,
} from '../data/community';
import type { SessionUser } from '../data/games';
import { subscribeRefresh } from '../data/refreshBus';
import { InviteMessageCard } from './InviteMessageCard';
import { PublicProfileModal } from './PublicProfileModal';

interface CommunityModalProps {
  user: SessionUser;
  onClose: () => void;
  view?: 'community' | 'friends';
  onBadgesChange?: () => void;
  onGameChanged?: () => void;
}

type CommunityTab = 'forum' | 'friends' | 'messages';

export function FriendsModal({
  user,
  onClose,
  onBadgesChange,
  onGameChanged,
}: {
  user: SessionUser;
  onClose: () => void;
  onBadgesChange?: () => void;
  onGameChanged?: () => void;
}) {
  return (
    <CommunityModal
      user={user}
      onClose={onClose}
      view="friends"
      onBadgesChange={onBadgesChange}
      onGameChanged={onGameChanged}
    />
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '操作失败，请稍后重试。';
}

function formatCommunityTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function skillLabel(level: string | null): string | null {
  if (!level) return null;
  return level in SKILL_LABELS ? SKILL_LABELS[level as SkillLevel] : null;
}

function initialsOf(name: string): string {
  return name.trim().slice(0, 1).toUpperCase() || '友';
}

function Avatar({
  user,
  size = 'normal',
  onClick,
}: {
  user: CommunityUser;
  size?: 'normal' | 'small';
  onClick?: () => void;
}) {
  const classes = `community-avatar${size === 'small' ? ' community-avatar--small' : ''}${
    onClick ? ' community-avatar--button' : ''
  }`;
  if (onClick) {
    return (
      <button
        type="button"
        className={classes}
        title="查看主页"
        aria-label={`查看 ${user.nickname} 的主页`}
        onClick={onClick}
      >
        {user.avatarUrl ? <img src={user.avatarUrl} alt="" /> : initialsOf(user.nickname)}
      </button>
    );
  }
  return (
    <span className={classes}>{user.avatarUrl ? <img src={user.avatarUrl} alt="" /> : initialsOf(user.nickname)}</span>
  );
}

function friendStateLabel(state: UserSearchResult['state']): string {
  if (state === 'friends') return '已是好友';
  if (state === 'outgoing') return '申请已发送';
  if (state === 'incoming') return '对方已申请';
  return '尚未添加';
}

export function CommunityModal({
  user,
  onClose,
  view = 'community',
  onBadgesChange,
  onGameChanged,
}: CommunityModalProps) {
  const isFriendsView = view === 'friends';
  const [tab, setTab] = useState<CommunityTab>(isFriendsView ? 'friends' : 'forum');

  const [posts, setPosts] = useState<ForumPost[]>([]);
  const [postsLoading, setPostsLoading] = useState(true);
  const [postsError, setPostsError] = useState<string | null>(null);
  const [postSport, setPostSport] = useState<SportId>('volleyball');
  const [postTitle, setPostTitle] = useState('');
  const [postBody, setPostBody] = useState('');
  const [postQuery, setPostQuery] = useState('');
  const [postFilter, setPostFilter] = useState<'all' | 'mine'>('all');
  const [posting, setPosting] = useState(false);
  const [composerError, setComposerError] = useState<string | null>(null);
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [commentBusyId, setCommentBusyId] = useState<string | null>(null);
  const [postBusyId, setPostBusyId] = useState<string | null>(null);
  const [likeBusyId, setLikeBusyId] = useState<string | null>(null);
  const [forumBusyError, setForumBusyError] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<ForumNotification[]>([]);
  const [notificationsError, setNotificationsError] = useState<string | null>(null);

  const [friendsData, setFriendsData] = useState<FriendshipData | null>(null);
  const [friendsLoading, setFriendsLoading] = useState(true);
  const [friendsError, setFriendsError] = useState<string | null>(null);
  const [friendActionId, setFriendActionId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<UserSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searched, setSearched] = useState(false);
  const [profilePeer, setProfilePeer] = useState<{ user: CommunityUser; canChat: boolean } | null>(null);

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [conversationsLoading, setConversationsLoading] = useState(true);
  const [conversationsError, setConversationsError] = useState<string | null>(null);
  const [activePeer, setActivePeer] = useState<CommunityUser | null>(null);
  const [activeCanChat, setActiveCanChat] = useState(true);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messagesError, setMessagesError] = useState<string | null>(null);
  const [messageDraft, setMessageDraft] = useState('');
  const [messageSending, setMessageSending] = useState(false);
  const [messageSendError, setMessageSendError] = useState<string | null>(null);
  const [refreshVersion, setRefreshVersion] = useState(0);

  const refreshForum = useCallback(async () => {
    setPostsLoading(true);
    setPostsError(null);
    try {
      setPosts(await listForumPosts(user));
    } catch (error) {
      setPostsError(errorMessage(error));
    } finally {
      setPostsLoading(false);
    }
  }, [user]);

  const refreshFriends = useCallback(async () => {
    setFriendsLoading(true);
    setFriendsError(null);
    try {
      setFriendsData(await listFriendships(user));
    } catch (error) {
      setFriendsError(errorMessage(error));
    } finally {
      setFriendsLoading(false);
    }
  }, [user]);

  const refreshConversations = useCallback(async () => {
    setConversationsLoading(true);
    setConversationsError(null);
    try {
      setConversations(await listConversations(user));
    } catch (error) {
      setConversationsError(errorMessage(error));
    } finally {
      setConversationsLoading(false);
    }
  }, [user]);

  const refreshNotifications = useCallback(async () => {
    setNotificationsError(null);
    try {
      const list = await listForumNotifications(user);
      setNotifications(list);
      if (list.some((notification) => notification.unread)) {
        try {
          await markForumNotificationsRead(user);
          setNotifications((current) => current.map((notification) => ({ ...notification, unread: false })));
          onBadgesChange?.();
        } catch {
          /* 已读标记失败不阻断查看评论消息 */
        }
      }
    } catch (error) {
      setNotificationsError(errorMessage(error));
    }
  }, [user, onBadgesChange]);

  useEffect(() => {
    if (isFriendsView) {
      void refreshFriends();
      void refreshConversations();
      return;
    }
    void refreshForum();
    void refreshNotifications();
  }, [isFriendsView, refreshForum, refreshFriends, refreshConversations, refreshNotifications, refreshVersion]);

  useEffect(
    () =>
      subscribeRefresh(() => {
        setRefreshVersion((value) => value + 1);
      }),
    [],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (tab !== 'messages' || !activePeer) return;
    let alive = true;
    setMessagesLoading(true);
    setMessagesError(null);
    setMessageSendError(null);
    void (async () => {
      try {
        const list = await listDirectMessages(user, activePeer.id);
        if (!alive) return;
        setMessages(list);
        try {
          await markConversationRead(user, activePeer.id);
        } catch {
          /* 已读标记失败不阻断查看私信 */
        }
        if (!alive) return;
        await refreshConversations();
      } catch (error) {
        if (alive) setMessagesError(errorMessage(error));
      } finally {
        if (alive) setMessagesLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [tab, activePeer, user, refreshConversations, refreshVersion]);

  useEffect(() => {
    if (tab !== 'messages' || activePeer) return;
    void refreshConversations();
  }, [tab, activePeer, refreshConversations, refreshVersion]);

  async function handleCreatePost(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setComposerError(null);
    const invalid = validatePostInput(postTitle, postBody);
    if (invalid) {
      setComposerError(invalid);
      return;
    }
    setPosting(true);
    try {
      await createForumPost(user, postSport, postTitle, postBody);
      setPostTitle('');
      setPostBody('');
      setPostSport('volleyball');
      await refreshForum();
    } catch (error) {
      setComposerError(errorMessage(error));
    } finally {
      setPosting(false);
    }
  }

  async function handleToggleLike(post: ForumPost) {
    const liked = post.likes.includes(user.id);
    setLikeBusyId(post.id);
    setForumBusyError(null);
    try {
      await setForumLike(user, post.id, !liked);
      await refreshForum();
    } catch (error) {
      setForumBusyError(errorMessage(error));
    } finally {
      setLikeBusyId(null);
    }
  }

  async function handleDeletePost(postId: string) {
    if (typeof window !== 'undefined' && !window.confirm('确定删除这条帖子吗？')) return;
    setPostBusyId(postId);
    setForumBusyError(null);
    try {
      await deleteForumPost(user, postId);
      await refreshForum();
    } catch (error) {
      setForumBusyError(errorMessage(error));
    } finally {
      setPostBusyId(null);
    }
  }

  async function handleAddComment(event: FormEvent<HTMLFormElement>, postId: string) {
    event.preventDefault();
    const draft = commentDrafts[postId] ?? '';
    const invalid = validateCommunityComment(draft);
    if (invalid) {
      setForumBusyError(invalid);
      return;
    }
    setCommentBusyId(postId);
    setForumBusyError(null);
    try {
      await addForumComment(user, postId, draft);
      setCommentDrafts((prev) => ({ ...prev, [postId]: '' }));
      await refreshForum();
    } catch (error) {
      setForumBusyError(errorMessage(error));
    } finally {
      setCommentBusyId(null);
    }
  }

  async function handleDeleteComment(commentId: string) {
    setCommentBusyId(commentId);
    setForumBusyError(null);
    try {
      await deleteForumComment(user, commentId);
      await refreshForum();
    } catch (error) {
      setForumBusyError(errorMessage(error));
    } finally {
      setCommentBusyId(null);
    }
  }

  async function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSearchError(null);
    const invalid = validateCommunitySearch(query);
    if (invalid) {
      setSearchError(invalid);
      setResults([]);
      setSearched(true);
      return;
    }
    setSearching(true);
    try {
      setResults(await searchCommunityUsers(user, query));
      setSearched(true);
    } catch (error) {
      setSearchError(errorMessage(error));
    } finally {
      setSearching(false);
    }
  }

  async function runFriendAction(action: () => Promise<void>) {
    setFriendActionId('busy');
    setFriendsError(null);
    try {
      await action();
      await refreshFriends();
      onBadgesChange?.();
      if (searched && query.trim()) {
        try {
          setResults(await searchCommunityUsers(user, query));
        } catch {
          // 保留已有搜索结果，刷新好友列表即可。
        }
      }
    } catch (error) {
      setFriendsError(errorMessage(error));
    } finally {
      setFriendActionId(null);
    }
  }

  function handleSearchFriendAction(result: UserSearchResult) {
    if (result.state === 'none') {
      void runFriendAction(() => sendFriendRequest(user, result.id));
    } else if (result.state === 'incoming' && result.friendshipId) {
      const id = result.friendshipId;
      void runFriendAction(() => respondFriendRequest(user, id, true));
    } else if (result.state === 'outgoing' && result.friendshipId) {
      const id = result.friendshipId;
      void runFriendAction(() => removeFriendship(user, id));
    }
  }

  function handleOpenConversation(friend: CommunityUser, canChat = true) {
    setActivePeer(friend);
    setActiveCanChat(canChat);
    setMessages([]);
    setMessagesError(null);
    setMessageDraft('');
    setMessageSendError(null);
    setTab('messages');
  }

  async function handleSendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activePeer) return;
    setMessageSendError(null);
    if (!activeCanChat) {
      setMessageSendError('接受对方球局邀请后，才能继续发送私信。');
      return;
    }
    const invalid = validateCommunityMessage(messageDraft);
    if (invalid) {
      setMessageSendError(invalid);
      return;
    }
    setMessageSending(true);
    try {
      const sent = await sendDirectMessage(user, activePeer.id, messageDraft);
      setMessages((prev) => [...prev, sent]);
      setMessageDraft('');
      await refreshConversations();
    } catch (error) {
      setMessageSendError(errorMessage(error));
    } finally {
      setMessageSending(false);
    }
  }

  async function handleInviteChanged() {
    if (activePeer) {
      try {
        setMessages(await listDirectMessages(user, activePeer.id));
      } catch {
        /* 邀请状态刷新失败时仍刷新会话列表 */
      }
    }
    await refreshConversations();
    onBadgesChange?.();
    onGameChanged?.();
  }

  const incomingCount = friendsData?.incoming.length ?? 0;
  const unreadCount = conversations.reduce((total, item) => total + item.unread, 0);
  const commentUnreadCount = notifications.filter((notification) => notification.unread).length;
  const visiblePosts = useMemo(
    () => filterForumPosts(posts, user.id, { mine: postFilter === 'mine', query: normalizePostSearch(postQuery) }),
    [posts, user.id, postFilter, postQuery],
  );

  return (
    <div
      className="modal-back community-back"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="community-modal"
        role="dialog"
        aria-modal="true"
        aria-label={isFriendsView ? '球友与私信' : '球友社区'}
      >
        <header className="community-head">
          <p className="eyebrow">{isFriendsView ? '球友' : '球友社区'}</p>
          <h2>{isFriendsView ? '找到球友，说句话' : '一起聊球，也一起约球'}</h2>
          <p>{isFriendsView ? '搜索同学、通过好友申请，再约一场说走就走的球。' : '在论坛分享约球、装备和训练心得。'}</p>
          <button
            type="button"
            className="community-close"
            aria-label={isFriendsView ? '关闭球友与私信' : '关闭社区'}
            onClick={onClose}
          >
            ×
          </button>
        </header>

        {isFriendsView ? (
          <div className="community-tabs" role="tablist" aria-label="球友栏目">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'friends'}
              className={`community-tab${tab === 'friends' ? ' is-active' : ''}`}
              onClick={() => {
                setTab('friends');
                void refreshFriends();
              }}
            >
              球友
              {incomingCount > 0 && <span className="community-badge">{incomingCount}</span>}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'messages'}
              className={`community-tab${tab === 'messages' ? ' is-active' : ''}`}
              onClick={() => {
                setActivePeer(null);
                setTab('messages');
              }}
            >
              私信
              {unreadCount > 0 && <span className="community-badge">{unreadCount}</span>}
            </button>
          </div>
        ) : (
          <div className="community-tabs" role="tablist" aria-label="社区栏目">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'forum'}
              className={`community-tab${tab === 'forum' ? ' is-active' : ''}`}
              onClick={() => setTab('forum')}
            >
              论坛
            </button>
          </div>
        )}

        <div className="community-body">
          {!isFriendsView && tab === 'forum' && (
            <>
              <form className="community-compose" onSubmit={(event) => void handleCreatePost(event)}>
                <div className="community-compose-head">
                  <div>
                    <h3>发布帖子</h3>
                    <p>把约球、装备、训练心得都放到这里。</p>
                  </div>
                  <select
                    aria-label="帖子运动分类"
                    value={postSport}
                    onChange={(event) => setPostSport(event.target.value as SportId)}
                  >
                    {(Object.keys(SPORTS) as SportId[]).map((sportId) => (
                      <option key={sportId} value={sportId}>
                        {SPORTS[sportId].label}
                      </option>
                    ))}
                  </select>
                </div>
                <input
                  className="community-input"
                  aria-label="帖子标题"
                  placeholder="标题：想聊点什么？"
                  maxLength={POST_TITLE_MAX}
                  value={postTitle}
                  onChange={(event) => setPostTitle(event.target.value)}
                />
                <textarea
                  className="community-textarea"
                  aria-label="帖子正文"
                  placeholder="正文：分享经验、约球或提问…"
                  maxLength={POST_BODY_MAX}
                  rows={3}
                  value={postBody}
                  onChange={(event) => setPostBody(event.target.value)}
                />
                <div className="community-compose-foot">
                  <span>
                    {postBody.length}/{POST_BODY_MAX}
                  </span>
                  <button type="submit" className="btn primary" disabled={posting}>
                    {posting ? '发布中…' : '发布帖子'}
                  </button>
                </div>
                {composerError && <p className="community-error">{composerError}</p>}
              </form>

              <section className="community-section community-notifications">
                <div className="community-notifications-head">
                  <h3>
                    评论消息
                    {commentUnreadCount > 0 && <span className="community-badge">{commentUnreadCount}</span>}
                  </h3>
                  <button type="button" className="community-link" onClick={() => void refreshNotifications()}>
                    刷新
                  </button>
                </div>
                {notificationsError && (
                  <div className="community-error-block">
                    <p className="community-error">{notificationsError}</p>
                    <button type="button" className="btn ghost" onClick={() => void refreshNotifications()}>
                      重试
                    </button>
                  </div>
                )}
                {!notificationsError && notifications.length === 0 && (
                  <p className="community-empty">还没有新的评论消息。</p>
                )}
                {notifications.length > 0 && (
                  <div className="community-notification-list">
                    {notifications.map((notification) => (
                      <div
                        key={notification.id}
                        className={`community-notification${notification.unread ? ' is-unread' : ''}`}
                      >
                        <Avatar
                          user={notification.actor}
                          size="small"
                          onClick={() => setProfilePeer({ user: notification.actor, canChat: false })}
                        />
                        <p>
                          <strong>{notification.actor.nickname}</strong> 评论了你的帖子《
                          {notification.postTitle}》：{notification.body}
                        </p>
                        <time>{formatCommunityTime(notification.createdAt)}</time>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <div className="community-post-tools">
                <div className="community-filter-tabs" role="group" aria-label="帖子范围">
                  <button
                    type="button"
                    className={`community-filter${postFilter === 'all' ? ' is-active' : ''}`}
                    aria-pressed={postFilter === 'all'}
                    onClick={() => setPostFilter('all')}
                  >
                    全部帖子
                  </button>
                  <button
                    type="button"
                    className={`community-filter${postFilter === 'mine' ? ' is-active' : ''}`}
                    aria-pressed={postFilter === 'mine'}
                    onClick={() => setPostFilter('mine')}
                  >
                    我的帖子
                  </button>
                </div>
                <input
                  className="community-input"
                  aria-label="搜索帖子"
                  placeholder="搜索标题、正文或作者"
                  maxLength={POST_SEARCH_MAX}
                  value={postQuery}
                  onChange={(event) => setPostQuery(event.target.value)}
                />
              </div>

              {postsError && (
                <div className="community-error-block">
                  <p className="community-error">{postsError}</p>
                  <button type="button" className="btn ghost" onClick={() => void refreshForum()}>
                    重试
                  </button>
                </div>
              )}
              {forumBusyError && <p className="community-error">{forumBusyError}</p>}
              {postsLoading && posts.length === 0 && <p className="community-loading">正在加载帖子…</p>}
              {!postsLoading && !postsError && posts.length === 0 && (
                <p className="community-empty">还没有帖子，来发布第一条吧。</p>
              )}
              {!postsLoading && !postsError && posts.length > 0 && visiblePosts.length === 0 && (
                <p className="community-empty">
                  {postFilter === 'mine' ? '你还没有发布符合条件的帖子。' : '没有找到匹配的帖子。'}
                </p>
              )}

              <div className="community-posts">
                {visiblePosts.map((post) => {
                  const liked = post.likes.includes(user.id);
                  return (
                    <article key={post.id} className="community-post">
                      <div className="community-post-head">
                        <Avatar
                          user={post.author}
                          onClick={() => setProfilePeer({ user: post.author, canChat: false })}
                        />
                        <div className="community-author">
                          <strong>{post.author.nickname}</strong>
                          <span>
                            @{post.author.username} · {formatCommunityTime(post.createdAt)}
                          </span>
                        </div>
                        {post.sport && <span className="community-tag">{SPORTS[post.sport].label}</span>}
                        {post.authorId === user.id && (
                          <button
                            type="button"
                            className="community-link danger"
                            disabled={postBusyId === post.id}
                            onClick={() => void handleDeletePost(post.id)}
                          >
                            删除
                          </button>
                        )}
                      </div>
                      <h3>{post.title}</h3>
                      <p className="community-post-body">{post.body}</p>
                      <div className="community-post-actions">
                        <button
                          type="button"
                          className={`community-action${liked ? ' is-liked' : ''}`}
                          disabled={likeBusyId === post.id}
                          onClick={() => void handleToggleLike(post)}
                        >
                          {liked ? '已赞' : '点赞'} {post.likes.length}
                        </button>
                        <span className="community-action">评论 {post.comments.length}</span>
                      </div>

                      {post.comments.length > 0 && (
                        <div className="community-comments">
                          {post.comments.map((comment) => (
                            <div key={comment.id} className="community-comment">
                              <Avatar
                                user={comment.author}
                                size="small"
                                onClick={() => setProfilePeer({ user: comment.author, canChat: false })}
                              />
                              <div>
                                <strong>{comment.author.nickname}</strong>
                                <span>{formatCommunityTime(comment.createdAt)}</span>
                                <p>{comment.body}</p>
                              </div>
                              {comment.authorId === user.id && (
                                <button
                                  type="button"
                                  className="community-link danger"
                                  disabled={commentBusyId === comment.id}
                                  onClick={() => void handleDeleteComment(comment.id)}
                                >
                                  删除
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      <form
                        className="community-comment-form"
                        onSubmit={(event) => void handleAddComment(event, post.id)}
                      >
                        <input
                          className="community-input"
                          aria-label="写评论"
                          placeholder="写下你的评论…"
                          maxLength={COMMUNITY_COMMENT_MAX}
                          value={commentDrafts[post.id] ?? ''}
                          onChange={(event) => setCommentDrafts((prev) => ({ ...prev, [post.id]: event.target.value }))}
                        />
                        <button type="submit" className="btn ghost" disabled={commentBusyId === post.id}>
                          {commentBusyId === post.id ? '发送中…' : '评论'}
                        </button>
                      </form>
                    </article>
                  );
                })}
              </div>
            </>
          )}

          {isFriendsView && tab === 'friends' && (
            <>
              <form className="community-search" onSubmit={(event) => void handleSearch(event)}>
                <input
                  className="community-input"
                  aria-label="搜索球友"
                  placeholder="搜索账户名或昵称"
                  maxLength={24}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
                <button type="submit" className="btn primary" disabled={searching}>
                  {searching ? '搜索中…' : '搜索球友'}
                </button>
              </form>
              {searchError && <p className="community-error">{searchError}</p>}
              {searched && results.length > 0 && (
                <section className="community-section">
                  <h3>搜索结果</h3>
                  <div className="community-people">
                    {results.map((result) => {
                      const level = skillLabel(result.skillLevel);
                      return (
                        <div key={result.id} className="community-person">
                          <Avatar
                            user={result}
                            onClick={() => setProfilePeer({ user: result, canChat: result.state === 'friends' })}
                          />
                          <div className="community-author">
                            <strong>{result.nickname}</strong>
                            <span>
                              @{result.username}
                              {level ? ` · ${level}` : ''}
                            </span>
                          </div>
                          <span className="community-state">{friendStateLabel(result.state)}</span>
                          {result.state === 'none' && (
                            <button
                              type="button"
                              className="btn ghost"
                              disabled={friendActionId === 'busy'}
                              onClick={() => handleSearchFriendAction(result)}
                            >
                              加好友
                            </button>
                          )}
                          {result.state === 'incoming' && (
                            <button
                              type="button"
                              className="btn ghost"
                              disabled={friendActionId === 'busy'}
                              onClick={() => handleSearchFriendAction(result)}
                            >
                              通过
                            </button>
                          )}
                          {result.state === 'outgoing' && (
                            <button
                              type="button"
                              className="btn ghost"
                              disabled={friendActionId === 'busy'}
                              onClick={() => handleSearchFriendAction(result)}
                            >
                              取消申请
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
              {searched && !searching && results.length === 0 && !searchError && (
                <p className="community-empty">没有找到匹配的球友，换个关键词试试。</p>
              )}
              {friendsError && <p className="community-error">{friendsError}</p>}
              {friendsLoading && !friendsData && <p className="community-loading">正在加载好友…</p>}
              {friendsData && (
                <>
                  <section className="community-section">
                    <h3>收到的申请 {friendsData.incoming.length > 0 ? `(${friendsData.incoming.length})` : ''}</h3>
                    {friendsData.incoming.length === 0 ? (
                      <p className="community-empty">暂时没有新的好友申请。</p>
                    ) : (
                      <div className="community-people">
                        {friendsData.incoming.map((link) => (
                          <div key={link.id} className="community-person">
                            <Avatar
                              user={link.user}
                              onClick={() => setProfilePeer({ user: link.user, canChat: false })}
                            />
                            <div className="community-author">
                              <strong>{link.user.nickname}</strong>
                              <span>@{link.user.username}</span>
                            </div>
                            <button
                              type="button"
                              className="btn primary"
                              disabled={friendActionId === 'busy'}
                              onClick={() => void runFriendAction(() => respondFriendRequest(user, link.id, true))}
                            >
                              通过
                            </button>
                            <button
                              type="button"
                              className="btn ghost"
                              disabled={friendActionId === 'busy'}
                              onClick={() => void runFriendAction(() => respondFriendRequest(user, link.id, false))}
                            >
                              拒绝
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  <section className="community-section">
                    <h3>我的好友 {friendsData.friends.length > 0 ? `(${friendsData.friends.length})` : ''}</h3>
                    {friendsData.friends.length === 0 ? (
                      <p className="community-empty">还没有好友，搜索账户名添加第一位球友吧。</p>
                    ) : (
                      <div className="community-people">
                        {friendsData.friends.map((link) => (
                          <div key={link.id} className="community-person">
                            <Avatar
                              user={link.user}
                              onClick={() => setProfilePeer({ user: link.user, canChat: true })}
                            />
                            <div className="community-author">
                              <strong>{link.user.nickname}</strong>
                              <span>@{link.user.username}</span>
                            </div>
                            <button
                              type="button"
                              className="btn ghost"
                              onClick={() => handleOpenConversation(link.user)}
                            >
                              发私信
                            </button>
                            <button
                              type="button"
                              className="community-link danger"
                              disabled={friendActionId === 'busy'}
                              onClick={() => {
                                if (
                                  typeof window !== 'undefined' &&
                                  !window.confirm(`确定删除好友 ${link.user.nickname} 吗？`)
                                ) {
                                  return;
                                }
                                if (activePeer?.id === link.user.id) setActivePeer(null);
                                void runFriendAction(() => removeFriendship(user, link.id));
                              }}
                            >
                              删除
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  <section className="community-section">
                    <h3>我发出的申请 {friendsData.outgoing.length > 0 ? `(${friendsData.outgoing.length})` : ''}</h3>
                    {friendsData.outgoing.length === 0 ? (
                      <p className="community-empty">暂时没有等待通过的申请。</p>
                    ) : (
                      <div className="community-people">
                        {friendsData.outgoing.map((link) => (
                          <div key={link.id} className="community-person">
                            <Avatar
                              user={link.user}
                              onClick={() => setProfilePeer({ user: link.user, canChat: false })}
                            />
                            <div className="community-author">
                              <strong>{link.user.nickname}</strong>
                              <span>@{link.user.username}</span>
                            </div>
                            <span className="community-state">等待通过</span>
                            <button
                              type="button"
                              className="community-link danger"
                              disabled={friendActionId === 'busy'}
                              onClick={() => void runFriendAction(() => removeFriendship(user, link.id))}
                            >
                              取消申请
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </>
              )}
            </>
          )}

          {isFriendsView && tab === 'messages' && (
            <>
              {activePeer ? (
                <>
                  <div className="community-thread-head">
                    <button
                      type="button"
                      className="btn ghost"
                      onClick={() => {
                        setActivePeer(null);
                        void refreshConversations();
                      }}
                    >
                      ← 返回私信列表
                    </button>
                    <Avatar
                      user={activePeer}
                      onClick={() => setProfilePeer({ user: activePeer, canChat: activeCanChat })}
                    />
                    <div className="community-author">
                      <strong>{activePeer.nickname}</strong>
                      <span>@{activePeer.username}</span>
                    </div>
                  </div>
                  {messagesError && <p className="community-error">{messagesError}</p>}
                  {messagesLoading && messages.length === 0 && <p className="community-loading">正在加载聊天记录…</p>}
                  <div className="community-thread">
                    {!messagesLoading && messages.length === 0 && !messagesError && (
                      <p className="community-empty">还没有聊过，打个招呼吧。</p>
                    )}
                    {messages.map((message) => {
                      const mine = message.senderId === user.id;
                      if (message.kind === 'game_invite' && message.invite) {
                        return (
                          <div
                            key={message.id}
                            className={`community-bubble community-bubble--invite${mine ? ' is-mine' : ''}`}
                          >
                            <InviteMessageCard
                              user={user}
                              invite={message.invite}
                              note={message.body}
                              onChanged={() => void handleInviteChanged()}
                              onAccepted={() => setActiveCanChat(true)}
                            />
                          </div>
                        );
                      }
                      return (
                        <div key={message.id} className={`community-bubble${mine ? ' is-mine' : ''}`}>
                          <p>{message.body}</p>
                          {message.kind === 'game_invite' && <small>邀请已无法查看</small>}
                          <span>{formatCommunityTime(message.createdAt)}</span>
                        </div>
                      );
                    })}
                  </div>
                  {activeCanChat ? (
                    <form className="community-message-form" onSubmit={(event) => void handleSendMessage(event)}>
                      <textarea
                        className="community-textarea"
                        aria-label="私信内容"
                        placeholder="输入私信内容，最多 500 字…"
                        maxLength={COMMUNITY_MESSAGE_MAX}
                        rows={2}
                        value={messageDraft}
                        onChange={(event) => setMessageDraft(event.target.value)}
                      />
                      <button type="submit" className="btn primary" disabled={messageSending}>
                        {messageSending ? '发送中…' : '发送私信'}
                      </button>
                    </form>
                  ) : (
                    <p className="community-note">接受对方球局邀请后，就可以继续发送私信。</p>
                  )}
                  {messageSendError && <p className="community-error">{messageSendError}</p>}
                </>
              ) : (
                <>
                  <p className="community-note">只有互为好友或接受过球局邀请，才能发送私信，消息只有你和对方可见。</p>
                  {conversationsError && (
                    <div className="community-error-block">
                      <p className="community-error">{conversationsError}</p>
                      <button type="button" className="btn ghost" onClick={() => void refreshConversations()}>
                        重试
                      </button>
                    </div>
                  )}
                  {conversationsLoading && conversations.length === 0 && (
                    <p className="community-loading">正在加载私信…</p>
                  )}
                  {!conversationsLoading && !conversationsError && conversations.length === 0 && (
                    <p className="community-empty">还没有好友或私信，先去「球友」添加好友吧。</p>
                  )}
                  <div className="community-conversations">
                    {conversations.map((item) => (
                      <button
                        key={item.friend.id}
                        type="button"
                        className="community-conversation"
                        onClick={() => handleOpenConversation(item.friend, item.canChat)}
                      >
                        <Avatar user={item.friend} />
                        <span className="community-conversation-text">
                          <strong>{item.friend.nickname}</strong>
                          <span>{item.lastMessage ? item.lastMessage.body : '还没有消息，点进来聊聊天吧。'}</span>
                        </span>
                        <span className="community-conversation-meta">
                          {item.lastMessage && <time>{formatCommunityTime(item.lastMessage.createdAt)}</time>}
                          {item.unread > 0 && <span className="community-badge">{item.unread}</span>}
                        </span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </section>
      {profilePeer && (
        <PublicProfileModal
          viewer={user}
          target={profilePeer.user}
          onClose={() => setProfilePeer(null)}
          onMessage={
            isFriendsView
              ? () => {
                  const peer = profilePeer.user;
                  setProfilePeer(null);
                  handleOpenConversation(peer, true);
                }
              : undefined
          }
          canMessage={profilePeer.canChat}
          onFriendshipChanged={() => {
            void refreshFriends();
            onBadgesChange?.();
          }}
        />
      )}
    </div>
  );
}
