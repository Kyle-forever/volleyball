import { useEffect, useMemo, useState } from 'react';
import {
  PERIODS,
  PERIOD_LABELS,
  WEEKDAY_LABELS,
  toggleAvailabilitySlot,
  type AvailabilitySlot,
  type AvailabilityPeriod,
} from '../domain/availability';
import { formatDayTime } from '../domain/draft';
import type { ProfileImageKind } from '../domain/image';
import { myGameRole, partitionMyGames, validateNickname, type MyGameRole } from '../domain/profile';
import { SPORTS } from '../domain/sports';
import type { UserInsights } from '../domain/userInsights';
import {
  COURT_LABELS,
  POSITION_LABELS,
  SKILL_LABELS,
  VOLLEYBALL_SIGNUP_POSITIONS,
  type PositionId,
  type SkillLevel,
} from '../domain/types';
import {
  getProfile,
  updateProfile,
  updateInvitePreferences,
  updateProfileImages,
  type DataMode,
  type Game,
  type SessionUser,
  type UserProfile,
} from '../data/games';
import { prepareProfileImage, removeProfileImage, uploadProfileImage } from '../data/profileImages';
import { subscribeRefresh } from '../data/refreshBus';
import { sportArtUrl } from './SportLanding';

interface ProfileCenterProps {
  user: SessionUser;
  games: Game[];
  insights?: UserInsights | null;
  mode: DataMode;
  leavingId: string | null;
  onClose: () => void;
  onSignOut: () => void;
  onLeave: (game: Game) => void;
  onOpenGame: (game: Game) => void;
  onProfileSaved: (user: SessionUser) => void;
}

type ProfileTab = 'games' | 'profile' | 'insights';
type GameFilter = 'all' | 'hosted' | 'joined';

function gameStatusLabel(game: Game): string {
  const full = game.registrations.length >= game.maxPlayers || game.status === 'full';
  if (full) return '已满员';
  if (game.status === 'finished') return '已结束';
  if (game.status === 'open') return '约球中';
  return '已关闭';
}

export function ProfileCenter({
  user,
  games,
  insights = null,
  mode,
  leavingId,
  onClose,
  onSignOut,
  onLeave,
  onOpenGame,
  onProfileSaved,
}: ProfileCenterProps) {
  const [tab, setTab] = useState<ProfileTab>('games');
  const [filter, setFilter] = useState<GameFilter>('all');
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [nickname, setNickname] = useState(user.name);
  const [positions, setPositions] = useState<PositionId[]>([]);
  const [skillLevel, setSkillLevel] = useState<SkillLevel>('casual');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(user.avatarUrl ?? null);
  const [coverUrl, setCoverUrl] = useState<string | null>(user.coverUrl ?? null);
  const [acceptsGameInvites, setAcceptsGameInvites] = useState(false);
  const [availabilitySlots, setAvailabilitySlots] = useState<AvailabilitySlot[]>([]);
  const [imageUploading, setImageUploading] = useState<ProfileImageKind | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [refreshVersion, setRefreshVersion] = useState(0);
  const now = useMemo(() => new Date(), []);
  const groups = useMemo(() => partitionMyGames(games, user.id), [games, user.id]);
  const visibleGames = filter === 'hosted' ? groups.hosted : filter === 'joined' ? groups.joined : groups.all;
  const displayName = profile?.nickname || user.name;

  useEffect(() => {
    let cancelled = false;
    setLoadingProfile(true);
    setError('');
    void getProfile(user)
      .then((next) => {
        if (cancelled) return;
        setProfile(next);
        setNickname(next.nickname);
        setPositions(next.preferredPositions);
        setSkillLevel(next.skillLevel);
        setAvatarUrl(next.avatarUrl);
        setCoverUrl(next.coverUrl);
        setAcceptsGameInvites(next.acceptsGameInvites);
        setAvailabilitySlots(next.availabilitySlots);
      })
      .catch((cause) => {
        if (cancelled) return;
        setError(cause instanceof Error ? cause.message : '个人资料加载失败');
      })
      .finally(() => {
        if (!cancelled) setLoadingProfile(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user, refreshVersion]);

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

  function togglePosition(id: PositionId) {
    setPositions((current) =>
      current.includes(id) ? current.filter((position) => position !== id) : [...current, id],
    );
    setMessage('');
  }

  async function saveProfile() {
    const issue = validateNickname(nickname);
    if (issue) {
      setError(issue);
      setMessage('');
      return;
    }
    setSaving(true);
    setError('');
    setMessage('');
    try {
      await updateProfile(user, { nickname, preferredPositions: positions, skillLevel });
      const next = await updateInvitePreferences(user, { acceptsGameInvites, availabilitySlots });
      setProfile(next);
      setNickname(next.nickname);
      setPositions(next.preferredPositions);
      setSkillLevel(next.skillLevel);
      setAvatarUrl(next.avatarUrl);
      setCoverUrl(next.coverUrl);
      setAcceptsGameInvites(next.acceptsGameInvites);
      setAvailabilitySlots(next.availabilitySlots);
      setMessage('资料已保存');
      onProfileSaved({
        ...user,
        preferredPositions: next.preferredPositions,
        name: next.nickname,
        avatarUrl: next.avatarUrl,
        coverUrl: next.coverUrl,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '资料保存失败，请稍后重试');
    } finally {
      setSaving(false);
    }
  }

  async function handleImageUpload(kind: ProfileImageKind, file: File) {
    setImageUploading(kind);
    setError('');
    setMessage('');
    try {
      const prepared = await prepareProfileImage(file, kind);
      const url = mode === 'cloud' ? await uploadProfileImage(user, kind, prepared.blob) : prepared.dataUrl;
      const next = await updateProfileImages(user, kind === 'avatar' ? { avatarUrl: url } : { coverUrl: url });
      setProfile(next);
      setAvatarUrl(next.avatarUrl);
      setCoverUrl(next.coverUrl);
      setMessage(kind === 'avatar' ? '头像已更新' : '背景图已更新');
      onProfileSaved({
        ...user,
        name: next.nickname,
        avatarUrl: next.avatarUrl,
        coverUrl: next.coverUrl,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '图片上传失败，请稍后重试');
    } finally {
      setImageUploading(null);
    }
  }

  async function handleImageRemove(kind: ProfileImageKind) {
    setImageUploading(kind);
    setError('');
    setMessage('');
    try {
      const next = await updateProfileImages(user, kind === 'avatar' ? { avatarUrl: null } : { coverUrl: null });
      if (mode === 'cloud') {
        await removeProfileImage(user, kind).catch(() => undefined);
      }
      setProfile(next);
      setAvatarUrl(next.avatarUrl);
      setCoverUrl(next.coverUrl);
      setMessage(kind === 'avatar' ? '头像已移除' : '背景图已移除');
      onProfileSaved({
        ...user,
        name: next.nickname,
        avatarUrl: next.avatarUrl,
        coverUrl: next.coverUrl,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '图片移除失败，请稍后重试');
    } finally {
      setImageUploading(null);
    }
  }

  function renderGame(game: Game) {
    const role = myGameRole(game, user.id) as MyGameRole | null;
    const sport = game.sport ?? 'volleyball';
    const venue = game.venue || COURT_LABELS[game.court];
    return (
      <li className="profile-game" key={game.id}>
        <img className="profile-game__logo" src={sportArtUrl(sport)} alt="" width={321} height={321} />
        <div className="profile-game__body">
          <div className="profile-game__top">
            <span className="profile-game__sport">{SPORTS[sport].label}</span>
            {role && <span className="profile-game__role">{role === 'host' ? '发起人' : '已报名'}</span>}
            <span className="badge">{gameStatusLabel(game)}</span>
          </div>
          <h3>{game.title}</h3>
          <p>
            {formatDayTime(game.startsAt, now)} · {venue} · {game.indoor ? '室内' : '室外'}
          </p>
          <small>
            已报名 {game.registrations.length} / {game.maxPlayers} 人
          </small>
        </div>
        <div className="profile-game__actions">
          <button type="button" className="btn" onClick={() => onOpenGame(game)}>
            查看球局
          </button>
          {role === 'joined' && game.status !== 'finished' && (
            <button type="button" className="btn" disabled={leavingId === game.id} onClick={() => onLeave(game)}>
              {leavingId === game.id ? '退出中…' : '退出球局'}
            </button>
          )}
        </div>
      </li>
    );
  }

  return (
    <div
      className="modal-back profile-back"
      role="presentation"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section className="profile-center" role="dialog" aria-modal="true" aria-labelledby="profile-center-title">
        <header className="profile-head">
          <div
            className={`profile-banner ${coverUrl ? 'has-image' : ''}`}
            style={coverUrl ? { backgroundImage: `url("${coverUrl}")` } : undefined}
            role={coverUrl ? 'img' : undefined}
            aria-label={coverUrl ? `${displayName} 的背景图` : undefined}
          >
            {!coverUrl && <span>在“个人资料”里上传一张背景图</span>}
          </div>
          <div className="profile-identity">
            <div className="profile-avatar" aria-hidden="true">
              {avatarUrl ? <img src={avatarUrl} alt="" /> : displayName.slice(0, 1) || '球'}
            </div>
            <div className="profile-identity-text">
              <h2 id="profile-center-title">{displayName}</h2>
              <p className="profile-handle">
                @{user.username} · {mode === 'cloud' ? 'Supabase 云端' : '本地演示模式'}
              </p>
            </div>
          </div>
          <button type="button" className="profile-close" onClick={onClose} aria-label="关闭个人中心">
            ✕
          </button>
        </header>

        <div className="profile-stats" aria-label="我的球局统计">
          <div className="profile-stat">
            <strong>{groups.hosted.length}</strong>
            <span>我发起的</span>
          </div>
          <div className="profile-stat">
            <strong>{groups.joined.length}</strong>
            <span>我报名的</span>
          </div>
          <div className="profile-stat">
            <strong>{groups.all.length}</strong>
            <span>我的球局</span>
          </div>
        </div>

        <div className="profile-tabs" role="tablist" aria-label="个人中心栏目">
          <button
            type="button"
            className={`profile-tab ${tab === 'games' ? 'active' : ''}`}
            role="tab"
            aria-selected={tab === 'games'}
            onClick={() => setTab('games')}
          >
            我的球局
          </button>
          <button
            type="button"
            className={`profile-tab ${tab === 'profile' ? 'active' : ''}`}
            role="tab"
            aria-selected={tab === 'profile'}
            onClick={() => setTab('profile')}
          >
            个人资料
          </button>
          <button
            type="button"
            className={`profile-tab ${tab === 'insights' ? 'active' : ''}`}
            role="tab"
            aria-selected={tab === 'insights'}
            onClick={() => setTab('insights')}
          >
            系统了解
          </button>
        </div>

        {tab === 'games' ? (
          <div className="profile-games" role="tabpanel">
            <div className="filters" role="group" aria-label="筛选我的球局">
              {(
                [
                  ['all', `全部 ${groups.all.length}`],
                  ['hosted', `我发起的 ${groups.hosted.length}`],
                  ['joined', `我报名的 ${groups.joined.length}`],
                ] as const
              ).map(([value, label]) => (
                <button
                  type="button"
                  key={value}
                  className={`chip ${filter === value ? 'active' : ''}`}
                  onClick={() => setFilter(value)}
                >
                  {label}
                </button>
              ))}
            </div>
            {visibleGames.length === 0 ? (
              <div className="empty profile-empty">
                {filter === 'hosted'
                  ? '你还没有发起过球局。'
                  : filter === 'joined'
                    ? '你还没有报名其他人的球局。'
                    : '还没有参与球局，去发现附近的球局吧。'}
                <button type="button" className="btn" onClick={onClose}>
                  去约球
                </button>
              </div>
            ) : (
              <ul className="profile-game-list">{visibleGames.map(renderGame)}</ul>
            )}
          </div>
        ) : tab === 'profile' ? (
          <form
            className="profile-form"
            role="tabpanel"
            onSubmit={(event) => {
              event.preventDefault();
              void saveProfile();
            }}
          >
            <p className="profile-form-note">
              账户名 <strong>@{user.username}</strong> 用于登录，注册后不可修改。
            </p>
            <div className="profile-media-grid">
              <div className="profile-media">
                <div className="profile-media__preview profile-media__preview--avatar">
                  {avatarUrl ? <img src={avatarUrl} alt="" /> : <span>{displayName.slice(0, 1) || '球'}</span>}
                </div>
                <div className="profile-media__body">
                  <strong>头像</strong>
                  <small>自动裁剪成方形并压缩，支持 JPG / PNG / WebP，最大 10 MB。</small>
                  <div className="profile-media__actions">
                    <label className="btn profile-media__label">
                      {imageUploading === 'avatar' ? '上传中…' : '上传头像'}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        disabled={imageUploading !== null}
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          event.target.value = '';
                          if (file) void handleImageUpload('avatar', file);
                        }}
                      />
                    </label>
                    {avatarUrl && (
                      <button
                        type="button"
                        className="btn"
                        disabled={imageUploading !== null}
                        onClick={() => void handleImageRemove('avatar')}
                      >
                        移除头像
                      </button>
                    )}
                  </div>
                </div>
              </div>
              <div className="profile-media">
                <div className="profile-media__preview profile-media__preview--cover">
                  {coverUrl ? <img src={coverUrl} alt="" /> : <span>背景预览</span>}
                </div>
                <div className="profile-media__body">
                  <strong>背景图</strong>
                  <small>显示在个人中心顶部，自动按宽幅裁剪并压缩，支持 JPG / PNG / WebP，最大 10 MB。</small>
                  <div className="profile-media__actions">
                    <label className="btn profile-media__label">
                      {imageUploading === 'cover' ? '上传中…' : '上传背景图'}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        disabled={imageUploading !== null}
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          event.target.value = '';
                          if (file) void handleImageUpload('cover', file);
                        }}
                      />
                    </label>
                    {coverUrl && (
                      <button
                        type="button"
                        className="btn"
                        disabled={imageUploading !== null}
                        onClick={() => void handleImageRemove('cover')}
                      >
                        移除背景图
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
            <label className="field">
              球友昵称
              <input
                value={nickname}
                maxLength={24}
                placeholder="别人在球局里看到的名字"
                onChange={(event) => {
                  setNickname(event.target.value);
                  setMessage('');
                }}
              />
            </label>
            <div className="field">
              运动水平
              <div className="profile-skill" role="group" aria-label="选择运动水平">
                {(Object.keys(SKILL_LABELS) as SkillLevel[]).map((level) => (
                  <button
                    type="button"
                    key={level}
                    className={`chip ${skillLevel === level ? 'active' : ''}`}
                    aria-pressed={skillLevel === level}
                    onClick={() => {
                      setSkillLevel(level);
                      setMessage('');
                    }}
                  >
                    {SKILL_LABELS[level]}
                  </button>
                ))}
              </div>
            </div>
            <div className="field">
              偏好位置（排球，可多选）
              <div className="profile-positions">
                {VOLLEYBALL_SIGNUP_POSITIONS.map((id) => (
                  <label key={id}>
                    <input type="checkbox" checked={positions.includes(id)} onChange={() => togglePosition(id)} />
                    {POSITION_LABELS[id]}
                  </label>
                ))}
              </div>
            </div>
            <div className="field profile-invite-field">
              球局邀请设置
              <label className="profile-toggle">
                <input
                  type="checkbox"
                  checked={acceptsGameInvites}
                  onChange={(event) => {
                    setAcceptsGameInvites(event.target.checked);
                    setMessage('');
                  }}
                />
                <span>
                  <strong>接收球局邀请</strong>
                  <small>开启后，球局发起人可在「排球智能补人」中邀请你；默认关闭。</small>
                </span>
              </label>
              <div className="availability-picker">
                <span className="profile-field-note">
                  每周可约时段（可选，用于排球智能补人的位置缺口匹配参考，不会直接展示给其他球友）
                </span>
                <div className="availability-grid" role="group" aria-label="每周可约时段">
                  {WEEKDAY_LABELS.map((day, dayIndex) => (
                    <div className="availability-row" key={day}>
                      <span className="availability-day">{day}</span>
                      <div className="availability-periods">
                        {PERIODS.map((period: AvailabilityPeriod) => {
                          const key = `${dayIndex}-${period}` as AvailabilitySlot;
                          const active = availabilitySlots.includes(key);
                          return (
                            <button
                              key={period}
                              type="button"
                              className={`chip${active ? ' active' : ''}`}
                              aria-pressed={active}
                              onClick={() => {
                                setAvailabilitySlots((current) => toggleAvailabilitySlot(current, dayIndex, period));
                                setMessage('');
                              }}
                            >
                              {PERIOD_LABELS[period]}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
                {availabilitySlots.length > 0 && (
                  <button
                    type="button"
                    className="community-link"
                    onClick={() => {
                      setAvailabilitySlots([]);
                      setMessage('');
                    }}
                  >
                    清空时段
                  </button>
                )}
              </div>
            </div>
            {error && (
              <p className="profile-error" role="alert">
                {error}
              </p>
            )}
            {message && (
              <p className="profile-success" role="status">
                {message}
              </p>
            )}
            <div className="profile-form-actions">
              <button type="submit" className="btn primary" disabled={saving || loadingProfile}>
                {saving ? '保存中…' : '保存资料'}
              </button>
              <small>{profile ? `当前水平：${SKILL_LABELS[profile.skillLevel]}` : '正在读取资料…'}</small>
            </div>
          </form>
        ) : (
          <div className="profile-insights" role="tabpanel">
            <p className="profile-insights__note">
              这些信息由你的个人资料和报名记录自动整理，仅你自己可见，会随着你参与球局逐渐更新。
            </p>
            {insights ? (
              <dl className="profile-insight-grid">
                <div className="profile-insight-item">
                  <dt>常用运动项目</dt>
                  <dd>
                    {insights.commonSports.length > 0
                      ? insights.commonSports.map((item) => `${item.label}（${item.count} 场）`).join('、')
                      : '暂无参与记录'}
                  </dd>
                </div>
                <div className="profile-insight-item">
                  <dt>擅长位置</dt>
                  <dd>
                    {insights.positions.length > 0 ? insights.positions.map((item) => item.label).join('、') : '未设置'}
                  </dd>
                </div>
                <div className="profile-insight-item">
                  <dt>空闲时间</dt>
                  <dd>{insights.availabilityLabel}</dd>
                </div>
                <div className="profile-insight-item">
                  <dt>历史参与频率</dt>
                  <dd>
                    {insights.participation.frequencyLabel} · 累计 {insights.participation.past} 场历史参与， 近 30 天{' '}
                    {insights.participation.last30Days} 场
                    {insights.participation.upcoming > 0 ? `，另有 ${insights.participation.upcoming} 场已报名` : ''}
                  </dd>
                </div>
                <div className="profile-insight-item">
                  <dt>经常一起运动的球友</dt>
                  <dd>
                    {insights.coPlayers.length > 0
                      ? insights.coPlayers
                          .slice(0, 3)
                          .map((item) => `${item.name}（${item.count} 次）`)
                          .join('、')
                      : '暂时还没有'}
                  </dd>
                </div>
                <div className="profile-insight-item">
                  <dt>个人水平</dt>
                  <dd>{insights.skillLabel}</dd>
                </div>
              </dl>
            ) : (
              <div className="empty profile-empty">正在整理你的打球画像…</div>
            )}
          </div>
        )}

        <footer className="profile-footer">
          <span>资料会用于球局报名、组局和同场球友展示。</span>
          <button type="button" className="btn" onClick={onSignOut}>
            退出登录
          </button>
        </footer>
      </section>
    </div>
  );
}
