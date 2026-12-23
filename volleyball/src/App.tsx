import { SportGuide } from './components/SportGuide';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { AuthModal } from './components/AuthModal';
import GameDetails from './components/GameDetails';
import { DetailBoundary } from './components/DetailBoundary';
import { GameList } from './components/GameList';
import { Header } from './components/Header';
import { applyTeams } from './domain/court';
import { Planner } from './components/Planner';
import { PlannerEntry } from './components/PlannerEntry';
import { ProfileCenter } from './components/ProfileCenter';
import { RefreshButton } from './components/RefreshButton';
import { SessionRunner } from './components/SessionRunner';
import { SportLanding } from './components/SportLanding';
import { Toast } from './components/Toast';
import { WeatherCard } from './components/WeatherCard';
import {
  createGame,
  dataMode,
  getProfile,
  getSessionUser,
  joinGame,
  leaveGame,
  listGames,
  listUserGameHistory,
  onAuthChange,
  signIn,
  signOut,
  signUp,
  subscribeGames,
  updateGameDetails,
  updateMyGamePositions,
  type DataMode,
  type Game,
  type SessionUser,
  type UserProfile,
} from './data/games';
import { manageGame, type GameManagementAction } from './data/gameManagement';
import { getCommunityBadges, type CommunityBadges } from './data/community';
import { getCurrentCoords } from './data/geolocation';
import { parseIntent } from './data/intent';
import { runRefreshHandlers } from './data/refreshBus';
import { clearSession, loadSession, saveSession } from './data/sessionStore';
import { loadDismissedRecommendationIds, saveDismissedRecommendationIds } from './data/recommendationStore';
import { fetchForecast, type CurrentWeather } from './data/weather';
import { createDefaultDraft, sportDefaults, validateDraft } from './domain/draft';
import { createPlannerDemo } from './domain/demoPlanner';
import { diffPlans } from './domain/diff';
import type { Coords } from './domain/geo';
import { mergeIntent, type IntentResult } from './domain/intent';
import { buildPlan, mergePlayers } from './domain/plan';
import { createSession, isPresent, startRound, type SessionState } from './domain/session';
import { minPlayers, SPORTS, type SportId } from './domain/sports';
import { SPORT_COLORS } from './domain/sportTheme';
import { VOLLEYBALL_SIGNUP_POSITIONS, type Draft, type PlayerInput, type Plan, type PositionId } from './domain/types';
import { buildUserInsights, recommendGameForUser } from './domain/userInsights';
import { assessWeather, findAlternativeWindows, sliceWindow, type HourlySeries } from './domain/weather';

const GameChat = lazy(() => import('./components/GameChat'));

const PoseReviewModal = lazy(() =>
  import('./components/PoseReviewModal').then((module) => ({ default: module.PoseReviewModal })),
);
const CommunityModal = lazy(() =>
  import('./components/CommunityModal').then((module) => ({ default: module.CommunityModal })),
);
const FriendsModal = lazy(() =>
  import('./components/CommunityModal').then((module) => ({ default: module.FriendsModal })),
);
const SmartFillModal = lazy(() =>
  import('./components/SmartFillModal').then((module) => ({ default: module.SmartFillModal })),
);

interface OverlayRect {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

function gameFromLocation() {
  const hash = new URLSearchParams(typeof window === 'undefined' ? '' : window.location.hash.slice(1));
  return { id: hash.get('game'), chat: hash.get('chat') === '1' };
}

export default function App() {
  const [selectedSport, setSelectedSport] = useState<SportId | null>(null);
  const [closingSport, setClosingSport] = useState(false);
  const [overlayOrigin, setOverlayOrigin] = useState<OverlayRect | null>(null);
  const overlaySheetRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const [draft, setDraft] = useState<Draft>(() => createDefaultDraft());
  const [intent, setIntent] = useState<IntentResult | null>(null);
  const [parsing, setParsing] = useState(false);
  const [demoActive, setDemoActive] = useState(false);
  const [demoText, setDemoText] = useState('');
  const [plannerExpandSignal, setPlannerExpandSignal] = useState(0);
  const [plannerFocusSignal, setPlannerFocusSignal] = useState(0);

  const [games, setGames] = useState<Game[]>([]);
  const [gamesLoaded, setGamesLoaded] = useState(false);
  const [gameRoute, setGameRoute] = useState(gameFromLocation);
  const detailId = gameRoute.id;
  const [mode, setMode] = useState<DataMode>(dataMode());
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const [leavingId, setLeavingId] = useState<string | null>(null);
  const [activeGameId, setActiveGameId] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [baseline, setBaseline] = useState<Plan | null>(null);
  const [session, setSession] = useState<SessionState | null>(null);

  const [user, setUser] = useState<SessionUser | null>(null);
  const [profileDetails, setProfileDetails] = useState<UserProfile | null>(null);
  const [historyGames, setHistoryGames] = useState<Game[]>([]);
  const [dismissedRecommendationIds, setDismissedRecommendationIds] = useState<string[]>([]);
  const [authOpen, setAuthOpen] = useState(false);
  const [friendsOpen, setFriendsOpen] = useState(false);
  const [communityOpen, setCommunityOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [poseOpen, setPoseOpen] = useState(false);
  const [smartFillId, setSmartFillId] = useState<string | null>(null);
  const [badges, setBadges] = useState<CommunityBadges>({ comments: 0, friendRequests: 0, gameInvites: 0 });
  const [toast, setToast] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [coords, setCoords] = useState<Coords | null>(null);
  const [locating, setLocating] = useState(false);

  const [series, setSeries] = useState<HourlySeries | null>(null);
  const [current, setCurrent] = useState<CurrentWeather | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(true);
  const [weatherError, setWeatherError] = useState('');

  const notify = useCallback((message: string) => setToast(message), []);

  const refreshCommunityBadges = useCallback(async () => {
    if (!user) {
      setBadges({ comments: 0, friendRequests: 0, gameInvites: 0 });
      return;
    }
    try {
      setBadges(await getCommunityBadges(user));
    } catch {
      setBadges({ comments: 0, friendRequests: 0, gameInvites: 0 });
    }
  }, [user]);

  const refreshAccount = useCallback(async () => {
    try {
      const sessionUser = await getSessionUser();
      if (!sessionUser) {
        setUser(null);
        setProfileDetails(null);
        setHistoryGames([]);
        setDismissedRecommendationIds([]);
        return;
      }
      setUser((current) => (current && current.id === sessionUser.id ? { ...current, ...sessionUser } : sessionUser));
      const [profile, history] = await Promise.all([
        getProfile(sessionUser).catch(() => null),
        listUserGameHistory(sessionUser).catch(() => []),
      ]);
      if (profile) {
        setProfileDetails(profile);
        setUser((current) =>
          current && current.id === sessionUser.id
            ? {
                ...current,
                name: profile.nickname || current.name,
                avatarUrl: profile.avatarUrl,
                coverUrl: profile.coverUrl,
                preferredPositions: profile.preferredPositions,
              }
            : current,
        );
      }
      setHistoryGames(history);
      setDismissedRecommendationIds(loadDismissedRecommendationIds(sessionUser.id));
    } catch {
      /* 账号资料刷新失败不阻断球局和天气刷新 */
    }
  }, []);

  const handleBadgesChange = useCallback(() => {
    void refreshCommunityBadges();
  }, [refreshCommunityBadges]);

  useEffect(() => {
    if (!user) {
      setBadges({ comments: 0, friendRequests: 0, gameInvites: 0 });
      return;
    }
    void refreshCommunityBadges();
    const timer = window.setInterval(() => void refreshCommunityBadges(), 60000);
    const onFocus = () => void refreshCommunityBadges();
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [user, refreshCommunityBadges]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const loadGames = useCallback(async () => {
    try {
      const next = await listGames();
      setGames(next);
      setMode(dataMode());
    } catch {
      setMode('demo');
    } finally {
      setGamesLoaded(true);
    }
  }, []);

  useEffect(() => {
    void loadGames();
    return subscribeGames(() => void loadGames());
  }, [loadGames]);

  useEffect(() => {
    let cancelled = false;
    const applyUser = (next: SessionUser | null) => {
      if (cancelled) return;
      setUser(next);
      if (!next) {
        setProfileDetails(null);
        return;
      }
      void getProfile(next)
        .then((profile) => {
          if (cancelled) return;
          setProfileDetails(profile);
          setUser((current) =>
            current && current.id === next.id
              ? {
                  ...current,
                  name: profile.nickname || current.name,
                  avatarUrl: profile.avatarUrl,
                  coverUrl: profile.coverUrl,
                  preferredPositions: profile.preferredPositions,
                }
              : current,
          );
        })
        .catch(() => undefined);
    };
    void getSessionUser().then(applyUser);
    const unsubscribe = onAuthChange(applyUser);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!user) {
      setProfileDetails(null);
      setHistoryGames([]);
      setDismissedRecommendationIds([]);
      return;
    }
    let cancelled = false;
    setDismissedRecommendationIds(loadDismissedRecommendationIds(user.id));
    void listUserGameHistory(user)
      .then((list) => {
        if (!cancelled) setHistoryGames(list);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [user]);

  useEffect(() => {
    const syncGame = () => setGameRoute(gameFromLocation());
    window.addEventListener('hashchange', syncGame);
    return () => window.removeEventListener('hashchange', syncGame);
  }, []);

  useEffect(() => {
    if (!detailId && window.location.hash === '#games') {
      document.getElementById('games')?.scrollIntoView();
    }
  }, [detailId]);

  const loadWeather = useCallback(async (position: Coords | null, signal?: AbortSignal) => {
    setWeatherLoading(true);
    setWeatherError('');
    try {
      const forecast = await fetchForecast(position?.lat, position?.lng, signal);
      if (signal?.aborted) return;
      setSeries(forecast.series);
      setCurrent(forecast.current);
    } catch (cause) {
      if (signal?.aborted) return;
      setWeatherError(cause instanceof Error ? cause.message : '天气加载失败');
    } finally {
      if (!signal?.aborted) setWeatherLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadWeather(coords, controller.signal);
    return () => controller.abort();
  }, [coords, loadWeather]);

  useEffect(() => {
    let cancelled = false;
    void getCurrentCoords()
      .then((position) => {
        if (!cancelled) setCoords(position);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const handleRefresh = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await Promise.all([loadGames(), loadWeather(coords), refreshAccount(), refreshCommunityBadges()]);
      await runRefreshHandlers();
      notify('已刷新，最新球局已同步');
    } catch {
      notify('刷新失败，请稍后重试');
    } finally {
      setRefreshing(false);
    }
  }, [refreshing, loadGames, loadWeather, coords, refreshAccount, refreshCommunityBadges, notify]);

  useEffect(() => {
    setSession(activeGameId ? loadSession(activeGameId) : null);
  }, [activeGameId]);

  const activeGame = useMemo(() => games.find((game) => game.id === activeGameId) ?? null, [games, activeGameId]);

  const registeredPlayers = useMemo<PlayerInput[]>(() => {
    if (!activeGame) return [];
    return activeGame.registrations.map((registration, index) => ({
      id: registration.playerId || `reg-${index}`,
      name: registration.name,
      positions: registration.positions?.length
        ? registration.positions
        : registration.position
          ? [registration.position]
          : ['flexible'],
      skill: registration.skillLevel === 'advanced' ? 4 : registration.skillLevel === 'newbie' ? 2 : 3,
      source: 'registration' as const,
    }));
  }, [activeGame]);

  const players = useMemo(() => mergePlayers(draft, registeredPlayers), [draft, registeredPlayers]);

  /** 开打之后改为只按实际到场的人计算，签到点掉的人不再被估算球员补齐。 */
  const executionStarted = session !== null && session.status !== 'checkin';
  const realRoster = activeGame && (draft.sport ?? 'volleyball') === 'volleyball' && registeredPlayers.length >= 4;
  const pool = realRoster ? registeredPlayers : players;
  const presentPlayers = useMemo(
    () => (session ? pool.filter((player) => isPresent(session, player.id)) : pool),
    [pool, session],
  );
  const planDraft = useMemo(
    () => (executionStarted ? { ...draft, targetPlayers: Math.max(4, presentPlayers.length) } : draft),
    [draft, executionStarted, presentPlayers.length],
  );
  const planPlayers = executionStarted ? presentPlayers : pool;
  const basePlan = useMemo(() => buildPlan({ draft: planDraft, players: planPlayers }), [planDraft, planPlayers]);
  const rosterKey = JSON.stringify([activeGameId, draft, planPlayers]);
  const [adjustment, setAdjustment] = useState<{ key: string; rows: PlayerInput[][] } | null>(null);
  const plan = useMemo(
    () => (adjustment?.key === rosterKey ? applyTeams(basePlan, adjustment.rows) : basePlan),
    [adjustment, rosterKey, basePlan],
  );
  const changes = useMemo(() => diffPlans(baseline, plan), [baseline, plan]);

  const assessment = useMemo(
    () => assessWeather(series ? sliceWindow(series, draft.startsAt, draft.durationMin) : null, draft.sport),
    [series, draft.startsAt, draft.durationMin, draft.sport],
  );

  const alternatives = useMemo(
    () => (series ? findAlternativeWindows(series, draft.startsAt, draft.durationMin, 2, draft.sport) : []),
    [series, draft.startsAt, draft.durationMin, draft.sport],
  );

  const handleDraftChange = useCallback(
    (patch: Partial<Draft>) => {
      setDemoActive(false);
      const sport = patch.sport;
      if (sport && sport !== (draft.sport ?? 'volleyball')) {
        setActiveGameId(null);
        setBaseline(null);
        setIntent(null);
        setSession(null);
        setDraft((previous) => ({
          ...previous,
          ...sportDefaults(sport),
          ...patch,
        }));
        return;
      }
      setDraft((previous) => ({ ...previous, ...patch }));
    },
    [draft.sport],
  );

  const resetSportNavigation = useCallback(() => {
    setActiveGameId(null);
    setBaseline(null);
    setIntent(null);
    setDemoActive(false);
    setDemoText('');
    setPlannerExpandSignal(0);
    setSession(null);
    setParsing(false);
    setGameRoute({ id: null, chat: false });
    if (typeof window !== 'undefined') {
      if (window.location.hash) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
      window.scrollTo({ top: 0 });
    }
  }, []);

  const handlePickSport = useCallback(
    (sport: SportId, origin?: DOMRect) => {
      if (origin && typeof window !== 'undefined') {
        setOverlayOrigin({
          top: Math.max(0, origin.top),
          left: Math.max(0, origin.left),
          right: Math.max(0, window.innerWidth - origin.right),
          bottom: Math.max(0, window.innerHeight - origin.bottom),
        });
      } else {
        setOverlayOrigin(null);
      }
      setClosingSport(false);
      setSelectedSport(sport);
      setDraft((previous) => ({ ...previous, ...sportDefaults(sport) }));
      resetSportNavigation();
    },
    [resetSportNavigation],
  );

  const handleSwitchSport = useCallback(() => {
    if (selectedSport === null) {
      resetSportNavigation();
      return;
    }
    if (closingSport) return;

    const reduceMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    setClosingSport(true);
    closeTimerRef.current = window.setTimeout(
      () => {
        closeTimerRef.current = null;
        const previousSport = selectedSport;
        setSelectedSport(null);
        setClosingSport(false);
        setOverlayOrigin(null);
        resetSportNavigation();
        if (typeof window !== 'undefined') {
          window.requestAnimationFrame(() => {
            document.querySelector<HTMLButtonElement>(`.sport-card[data-sport="${previousSport}"]`)?.focus();
          });
        }
      },
      reduceMotion ? 0 : 300,
    );
  }, [closingSport, resetSportNavigation, selectedSport]);

  const handlePlannerDemo = useCallback(() => {
    if (!selectedSport) return;
    const demo = createPlannerDemo(selectedSport);
    setDemoActive(true);
    setDemoText(demo.text);
    setDraft(demo.draft);
    setIntent(demo.intent);
    setActiveGameId(null);
    setBaseline(null);
    setSession(null);
    setParsing(false);
    setPlannerExpandSignal((value) => value + 1);
    setPlannerFocusSignal((value) => value + 1);
  }, [selectedSport]);

  const handleOpenPlanner = useCallback(() => {
    setPlannerFocusSignal((value) => value + 1);
  }, []);

  useEffect(
    () => () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    if (!selectedSport) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [selectedSport]);

  useEffect(() => {
    if (selectedSport) overlaySheetRef.current?.focus();
  }, [selectedSport]);

  useEffect(() => {
    if (!selectedSport) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !closingSport) handleSwitchSport();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closingSport, handleSwitchSport, selectedSport]);

  useEffect(() => {
    if (selectedSport && detailId) overlaySheetRef.current?.scrollTo({ top: 0 });
  }, [detailId, selectedSport]);

  useEffect(() => {
    if (!plannerFocusSignal) return;
    const target = document.getElementById('planner');
    if (!target) return;
    const reduceMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
  }, [plannerFocusSignal]);

  const handleLocate = useCallback(async (): Promise<Coords | null> => {
    setLocating(true);
    try {
      const position = await getCurrentCoords();
      setCoords(position);
      notify('已获取你的位置，可按距离选球场和球局');
      return position;
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : '定位失败，请稍后重试');
      return null;
    } finally {
      setLocating(false);
    }
  }, [notify]);

  const handleParse = useCallback(
    async (text: string) => {
      setParsing(true);
      setDemoActive(false);
      try {
        const locked = selectedSport;
        const result = await parseIntent(text, new Date(), locked ?? draft.sport);
        const detected = result.patch.sport;
        const sport = locked ?? detected ?? draft.sport ?? 'volleyball';
        const understood =
          locked && detected && detected !== locked
            ? result.understood.filter((fact) => !fact.startsWith('项目：'))
            : result.understood;
        setIntent({
          ...result,
          patch: locked ? { ...result.patch, sport: locked } : result.patch,
          understood,
        });
        if (locked && detected && detected !== locked) {
          notify(`当前在${SPORTS[locked].label}页面，已按${SPORTS[locked].label}生成方案`);
        }
        if (sport !== (draft.sport ?? 'volleyball')) {
          setActiveGameId(null);
          setBaseline(null);
        }
        setDraft((previous) => {
          const base = sport === (previous.sport ?? 'volleyball') ? previous : { ...previous, ...sportDefaults(sport) };
          return mergeIntent(base, {
            ...result.patch,
            sport,
            racketFormat: result.patch.racketFormat ?? base.racketFormat,
          });
        });
        if (result.source === 'local') notify('已用本地解析生成草稿，可逐项修改');
      } finally {
        setParsing(false);
      }
    },
    [notify, draft.sport, selectedSport],
  );

  const handlePublish = useCallback(async () => {
    if (!user) {
      setAuthOpen(true);
      notify('登录后即可发布球局');
      return;
    }
    const [issue] = validateDraft(draft);
    if (issue) {
      notify(issue.message);
      return;
    }
    setPublishing(true);
    try {
      const id = await createGame(draft, user.name);
      setActiveGameId(id);
      setBaseline(plan);
      notify('球局已发布，等球友加入');
      await loadGames();
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : '发布失败，请重试');
    } finally {
      setPublishing(false);
    }
  }, [draft, plan, user, notify, loadGames]);

  const handleJoin = useCallback(
    async (game: Game, positions: PositionId[]) => {
      if (!user) {
        setAuthOpen(true);
        notify('先登录，再报名球局');
        return;
      }
      if (
        (game.sport ?? 'volleyball') === 'volleyball' &&
        VOLLEYBALL_SIGNUP_POSITIONS.filter((id) => positions.includes(id)).length < 2
      ) {
        notify('请至少选择两个排球位置');
        return;
      }
      setJoiningId(game.id);
      try {
        await joinGame(game.id, user, positions);
        notify('报名成功');
        const sport = game.sport ?? 'volleyball';
        setDraft((previous) => ({
          ...previous,
          ...sportDefaults(sport),
          title: game.title,
          startsAt: game.startsAt,
          durationMin: game.durationMin ?? 120,
          courtIds: game.courtIds?.length ? game.courtIds : [game.court],
          targetPlayers: game.maxPlayers,
          maxCourts: Math.max(1, game.courtIds?.length ?? previous.maxCourts),
          venue: game.venue ?? '',
          indoor: game.indoor ?? false,
          racketFormat: game.racketFormat,
        }));
        setActiveGameId(game.id);
        if (selectedSport && selectedSport !== sport) setSelectedSport(sport);
        setBaseline(null);
        setIntent(null);
        await loadGames();
      } catch (cause) {
        notify(cause instanceof Error ? cause.message : '报名失败');
      } finally {
        setJoiningId(null);
      }
    },
    [user, notify, loadGames, selectedSport],
  );

  const handleLeave = useCallback(
    async (game: Game) => {
      if (!user || leavingId) return;
      setLeavingId(game.id);
      try {
        await leaveGame(game.id, user);
        setGames((current) =>
          current.map((item) =>
            item.id === game.id
              ? {
                  ...item,
                  registrations: item.registrations.filter((registration) => registration.playerId !== user.id),
                }
              : item,
          ),
        );
        if (activeGameId === game.id) {
          setActiveGameId(null);
          setBaseline(null);
        }
        notify('已退出球局');
        await loadGames();
      } catch (error) {
        notify(error instanceof Error ? error.message : '退出失败，请重试');
      } finally {
        setLeavingId(null);
      }
    },
    [user, leavingId, activeGameId, notify, loadGames],
  );

  const handleManage = useCallback(
    async (game: Game, action: GameManagementAction) => {
      if (!user || game.hostId !== user.id) {
        notify('只有当前房主可以管理球局');
        return;
      }
      if (action.type === 'update') {
        try {
          await updateGameDetails(
            game.id,
            user,
            {
              startsAt: action.startsAt,
              venue: action.venue,
              indoor: action.indoor,
              courtIds: action.courtIds,
            },
            game.sport ?? 'volleyball',
          );
          if (mode === 'cloud') {
            await loadGames();
          } else {
            setGames((current) =>
              current.map((item) =>
                item.id === game.id
                  ? {
                      ...item,
                      startsAt: action.startsAt,
                      venue: action.venue.trim() || undefined,
                      indoor: action.indoor,
                      courtIds: [...action.courtIds],
                      court: action.courtIds[0] ?? item.court,
                    }
                  : item,
              ),
            );
          }
          notify('球局时间与地点已更新');
        } catch (cause) {
          notify(cause instanceof Error ? cause.message : '保存失败，请重试');
        }
        return;
      }
      if (mode !== 'cloud') {
        notify('该管理操作暂不支持演示模式');
        return;
      }
      try {
        await manageGame(game.id, action);
        if (action.type === 'disband') {
          setGames((current) => current.filter((item) => item.id !== game.id));
          if (activeGameId === game.id) {
            setActiveGameId(null);
            setBaseline(null);
          }
          if (gameFromLocation().id === game.id) window.location.hash = '#games';
          notify('球局已解散');
        } else {
          setGames((current) =>
            current.map((item) => {
              if (item.id !== game.id) return item;
              if (action.type === 'transfer') return { ...item, hostId: action.playerId };
              const registrations = item.registrations.filter((player) => player.playerId !== action.playerId);
              return {
                ...item,
                registrations,
                status: item.status === 'full' && registrations.length < item.maxPlayers ? 'open' : item.status,
              };
            }),
          );
          notify(action.type === 'transfer' ? '房主已转让' : '已移出球友');
        }
        await loadGames();
      } catch (cause) {
        notify(cause instanceof Error ? cause.message : '管理操作失败，请重试');
      }
    },
    [mode, user, activeGameId, loadGames, notify],
  );

  const handleUpdatePositions = useCallback(
    async (game: Game, positions: PositionId[]) => {
      if (!user) {
        setAuthOpen(true);
        return;
      }
      try {
        await updateMyGamePositions(game.id, user, positions);
        if (mode === 'cloud') {
          await loadGames();
        } else {
          setGames((current) =>
            current.map((item) =>
              item.id === game.id
                ? {
                    ...item,
                    registrations: item.registrations.map((player) =>
                      player.playerId === user.id
                        ? {
                            ...player,
                            position: positions[0] ?? null,
                            positions: [...positions],
                          }
                        : player,
                    ),
                  }
                : item,
            ),
          );
        }
        notify('位置已更新');
      } catch (cause) {
        notify(cause instanceof Error ? cause.message : '位置保存失败，请重试');
        throw cause;
      }
    },
    [user, mode, loadGames, notify],
  );

  const handleRescheduled = useCallback(
    async (gameId: string, startsAt: string) => {
      const normalized = new Date(startsAt).toISOString();
      setGames((current) => current.map((item) => (item.id === gameId ? { ...item, startsAt: normalized } : item)));
      notify('球局时间已更新，正式阵容已失效并等待发起人重新发布');
      await loadGames();
    },
    [loadGames, notify],
  );

  const handleCreateSession = useCallback(() => {
    if (!activeGame) return;
    if ((activeGame.sport ?? 'volleyball') === 'volleyball' && activeGame.registrations.length < 4) {
      notify('实际报名满 4 人后才能签到，预估球员不能参赛');
      return;
    }
    const ids = plan.teams.flatMap((team) => team.players.map((player) => player.id));
    const next = createSession(activeGame.id, plan, ids);
    setSession(next);
    saveSession(next);
    setBaseline((previous) => previous ?? plan);
    notify('已进入签到，确认到场人数后开始比赛');
  }, [activeGame, plan, notify]);

  const handleSessionChange = useCallback((next: SessionState) => {
    setSession(next);
    saveSession(next);
  }, []);

  const handleStartGame = useCallback(() => {
    if (!session) return;
    const roster = plan.teams.flatMap((team) => team.players).filter((player) => isPresent(session, player.id));
    const required = minPlayers(draft.sport ?? 'volleyball', draft.racketFormat ?? 'singles');
    if (roster.length < required) {
      notify(`至少 ${required} 人到场才能开局`);
      return;
    }
    if ((draft.sport ?? 'volleyball') === 'volleyball' && roster.some((player) => player.source === 'estimated')) {
      notify('请等待至少 4 名球友报名');
      return;
    }
    const nextPlan =
      (draft.sport ?? 'volleyball') === 'volleyball' &&
      roster.length === plan.teams.flatMap((team) => team.players).length
        ? plan
        : buildPlan({ draft: { ...planDraft, targetPlayers: roster.length }, players: roster });
    const started = { ...startRound(session, plan), planSignature: nextPlan.signature };
    setSession(started);
    saveSession(started);
    notify(`按 ${roster.length} 人重新分队，开始第 1 局`);
  }, [session, plan, planDraft, draft.sport, draft.racketFormat, notify]);

  const handleResetSession = useCallback(() => {
    if (!activeGame) return;
    clearSession(activeGame.id);
    setSession(null);
    setBaseline(null);
    notify('已清空本场执行记录');
  }, [activeGame, notify]);

  const handleAuth = useCallback(
    async (authMode: 'signin' | 'signup', username: string, password: string, nickname: string) => {
      if (authMode === 'signup') await signUp(username, password, nickname);
      else await signIn(username, password);
      const next = await getSessionUser();
      setUser(next);
      if (next) {
        try {
          const profile = await getProfile(next);
          setProfileDetails(profile);
          setUser({
            ...next,
            name: profile.nickname || next.name,
            avatarUrl: profile.avatarUrl,
            coverUrl: profile.coverUrl,
            preferredPositions: profile.preferredPositions,
          });
        } catch {
          /* 资料增强失败不阻断登录 */
        }
      }
      notify(authMode === 'signup' ? '注册并登录成功' : '登录成功');
    },
    [notify],
  );

  const handleSignOut = useCallback(async () => {
    await signOut();
    setUser(null);
    notify('已退出登录');
  }, [notify]);

  const handleOpenProfile = useCallback(() => {
    if (!user) {
      setAuthOpen(true);
      notify('登录后查看个人中心');
      return;
    }
    setProfileOpen(true);
  }, [user, notify]);

  const handleOpenCommunity = useCallback(() => {
    if (!user) {
      setAuthOpen(true);
      notify('登录后进入球友社区');
      return;
    }
    setCommunityOpen(true);
  }, [user, notify]);

  const handleOpenFriends = useCallback(() => {
    if (!user) {
      setAuthOpen(true);
      notify('登录后查看球友与私信');
      return;
    }
    setFriendsOpen(true);
  }, [user, notify]);

  const handleOpenGame = useCallback(
    (game: Game) => {
      setProfileOpen(false);
      handlePickSport(game.sport ?? 'volleyball');
      const hash = '#game=' + encodeURIComponent(game.id);
      window.history.replaceState(null, '', window.location.pathname + window.location.search + hash);
      setGameRoute({ id: game.id, chat: false });
      window.scrollTo({ top: 0 });
    },
    [handlePickSport],
  );

  const detailGame = games.find((game) => game.id === detailId) ?? null;
  const smartFillGame = games.find((game) => game.id === smartFillId) ?? null;
  const insightGames = useMemo(() => {
    const byId = new Map<string, Game>();
    for (const game of [...historyGames, ...games]) byId.set(game.id, game);
    return Array.from(byId.values());
  }, [historyGames, games]);
  const userInsights = useMemo(() => {
    if (!user || !profileDetails) return null;
    return buildUserInsights({ profile: profileDetails, games: insightGames, userId: user.id });
  }, [user, profileDetails, insightGames]);
  const recommendation = useMemo(() => {
    if (!user || !profileDetails) return null;
    return recommendGameForUser({
      profile: profileDetails,
      games: insightGames,
      userId: user.id,
      dismissedIds: dismissedRecommendationIds,
    });
  }, [user, profileDetails, insightGames, dismissedRecommendationIds]);
  const handleOpenRecommendation = useCallback(
    (gameId: string) => {
      const game = insightGames.find((item) => item.id === gameId);
      if (game) handleOpenGame(game);
    },
    [handleOpenGame, insightGames],
  );
  const handleDismissRecommendation = useCallback(
    (gameId: string) => {
      if (!user) return;
      const next = [gameId, ...dismissedRecommendationIds.filter((id) => id !== gameId)];
      setDismissedRecommendationIds(next);
      saveDismissedRecommendationIds(user.id, next);
    },
    [user, dismissedRecommendationIds],
  );
  const detailView = (
    <>
      {detailId && gameRoute.chat && (
        <Suspense fallback={<p className="game-detail">正在加载聊天…</p>}>
          <GameChat
            gameId={detailId}
            game={detailGame}
            loading={!gamesLoaded}
            userId={user?.id}
            cloud={mode === 'cloud'}
            onLogin={() => setAuthOpen(true)}
          />
        </Suspense>
      )}

      {detailId && !gameRoute.chat && (
        <DetailBoundary key={detailId}>
          <GameDetails
            onAuth={() => setAuthOpen(true)}
            key={detailId}
            game={detailGame}
            loading={!gamesLoaded}
            userId={user?.id}
            userName={user?.name}
            joining={joiningId === detailId}
            leaving={leavingId === detailId}
            onLeave={(game) => void handleLeave(game)}
            manage={user ? handleManage : undefined}
            onUpdatePositions={user ? handleUpdatePositions : undefined}
            forecast={series}
            onJoin={(game, positions) => void handleJoin(game, positions)}
            onSmartFill={user && detailId ? () => setSmartFillId(detailId) : undefined}
            onRescheduled={handleRescheduled}
          />
        </DetailBoundary>
      )}
    </>
  );

  const poseEntry = (
    <button type="button" className="pose-entry" aria-haspopup="dialog" onClick={() => setPoseOpen(true)}>
      <svg
        viewBox="0 0 100 80"
        fill="none"
        stroke="currentColor"
        strokeWidth="5"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <path d="M5 22V6h16M79 74h16V58M5 58v16h16" strokeWidth="2" opacity=".55" />
        <circle cx="46" cy="15" r="7" fill="currentColor" stroke="none" />
        <path d="M42 28 28 46 49 50 41 69M28 46 20 57 12 69M42 28 56 38 77 33" strokeLinejoin="round" />
        <path d="M42 28 61 33 77 33" strokeWidth="3" />
        <g fill="#ffae79" stroke="none">
          <circle cx="28" cy="46" r="4" />
          <circle cx="49" cy="50" r="4" />
          <circle cx="56" cy="38" r="4" />
          <circle cx="82" cy="17" r="10" />
        </g>
        <path d="M73 17q10 2 12-9M82 15q7 2 8 8M82 15q-3 7 1 12" stroke="#24382e" strokeWidth="1.5" />
      </svg>
      <span>
        <strong>排球垫球动作分析</strong>
        <small>选取 5–15 秒视频，查看姿势和改进建议</small>
      </span>
      <b>
        开始复盘 <span aria-hidden="true">→</span>
      </b>
    </button>
  );

  const headerProps = {
    user,
    mode,
    onAuth: () => setAuthOpen(true),
    onSignOut: () => void handleSignOut(),
    onFriends: handleOpenFriends,
    onCommunity: handleOpenCommunity,
    onProfile: handleOpenProfile,
    friendRequests: user ? badges.friendRequests : 0,
    commentNotifications: user ? badges.comments : 0,
    gameInvites: user ? badges.gameInvites : 0,
  };
  const overlayStyle = selectedSport
    ? ({
        '--sport-color': SPORT_COLORS[selectedSport],
        '--sheet-top': overlayOrigin ? `${overlayOrigin.top}px` : '18vh',
        '--sheet-right': overlayOrigin ? `${overlayOrigin.right}px` : '14vw',
        '--sheet-bottom': overlayOrigin ? `${overlayOrigin.bottom}px` : '20vh',
        '--sheet-left': overlayOrigin ? `${overlayOrigin.left}px` : '14vw',
      } as CSSProperties)
    : undefined;

  return (
    <main className="shell">
      {selectedSport === null && detailId ? (
        <>
          <Header {...headerProps} onHome={handleSwitchSport} />
          {detailView}
        </>
      ) : (
        <div
          className={`landing-stage${selectedSport && !closingSport ? ' is-covered' : ''}`}
          aria-hidden={selectedSport ? true : undefined}
          inert={selectedSport ? true : undefined}
        >
          <Header {...headerProps} />
          <SportLanding
            onPick={handlePickSport}
            recommendation={recommendation}
            onOpenRecommendation={handleOpenRecommendation}
            onDismissRecommendation={handleDismissRecommendation}
          />
        </div>
      )}

      {selectedSport !== null && (
        <div
          className={`sport-overlay${closingSport ? ' is-leaving' : ''}`}
          role="dialog"
          aria-modal="true"
          aria-label={`${SPORTS[selectedSport].label}球局`}
          style={overlayStyle}
        >
          <div className="sport-overlay__backdrop" aria-hidden="true" />
          <div className="sport-overlay__sheet" ref={overlaySheetRef} tabIndex={-1}>
            <div className="shell sport-overlay__inner">
              <Header
                {...headerProps}
                sport={selectedSport}
                onSwitchSport={handleSwitchSport}
                onHome={handleSwitchSport}
              />
              {detailView}
              <div hidden={Boolean(detailId)}>
                <PlannerEntry sport={selectedSport} onDemo={handlePlannerDemo} onOpen={handleOpenPlanner} />
                {selectedSport === 'volleyball' && !detailId && (
                  <SportGuide
                    games={games}
                    loaded={gamesLoaded}
                    user={user}
                    draft={draft}
                    demo={mode === 'demo'}
                    series={weatherError ? null : series}
                    onAuth={() => setAuthOpen(true)}
                    onTime={(startsAt) => handleDraftChange({ startsAt })}
                  />
                )}
                {selectedSport === 'volleyball' && poseEntry}
                {draft.indoor ? (
                  <div className="context-bar context-bar--indoor" role="note">
                    已选室内场地，无需参考室外天气。
                  </div>
                ) : (
                  <WeatherCard
                    current={current}
                    assessment={assessment}
                    loading={weatherLoading}
                    error={weatherError}
                    alternatives={alternatives}
                    onRefresh={() => void loadWeather(coords)}
                    onPickTime={(iso) => handleDraftChange({ startsAt: iso })}
                  />
                )}

                <GameList
                  games={games}
                  coords={coords}
                  locating={locating}
                  onLocate={() => void handleLocate()}
                  lockedSport={selectedSport}
                />

                <section id="planner">
                  <div className="section-head">
                    <div>
                      <h2>AI 组局参谋</h2>
                      <small>结合天气、人数、场地与位置偏好，生成可解释、可修改的组局方案</small>
                    </div>
                    <small>建议可修改，由组织者确认后才发布</small>
                  </div>
                  {demoActive && (
                    <div className="planner-demo-note" role="status">
                      <strong>免登录演示</strong>
                      <span>已用示例需求生成完整草稿，可逐项修改；发布球局仍需登录。</span>
                    </div>
                  )}
                  <Planner
                    key={selectedSport}
                    court={{ key: rosterKey, onEdit: (rows) => setAdjustment(rows ? { key: rosterKey, rows } : null) }}
                    draft={draft}
                    onChange={handleDraftChange}
                    intent={intent}
                    parsing={parsing}
                    onParse={(text) => void handleParse(text)}
                    plan={plan}
                    assessment={assessment}
                    changes={changes}
                    published={Boolean(activeGameId)}
                    publishing={publishing}
                    lockedSport={selectedSport}
                    coords={coords}
                    locating={locating}
                    onLocate={handleLocate}
                    onAcceptChanges={() => {
                      setBaseline(plan);
                      notify('已按新方案更新');
                    }}
                    onPublish={() => void handlePublish()}
                    demoText={demoText}
                    expandSignal={plannerExpandSignal}
                    demo={demoActive}
                  />
                </section>

                {activeGame && (
                  <SessionRunner
                    game={activeGame}
                    plan={plan}
                    session={session}
                    onCreate={handleCreateSession}
                    onStartGame={handleStartGame}
                    onChange={handleSessionChange}
                    onReset={handleResetSession}
                  />
                )}

                <footer className="footer">
                  <span>野球局 · 把一句约球想法变成一场打得成的球</span>
                  <span>天气来自 Open-Meteo；球局数据来自 {mode === 'cloud' ? 'Supabase' : '本地演示存储'}</span>
                </footer>
              </div>
            </div>
          </div>
          <div className="sport-overlay__tint" aria-hidden="true" />
        </div>
      )}

      {authOpen && <AuthModal onClose={() => setAuthOpen(false)} onSubmit={handleAuth} />}
      {communityOpen && user && (
        <Suspense
          fallback={
            <div className="modal-back">
              <p className="game-detail">正在加载球友社区…</p>
            </div>
          }
        >
          <CommunityModal
            user={user}
            onClose={() => setCommunityOpen(false)}
            onBadgesChange={handleBadgesChange}
            onGameChanged={() => void loadGames()}
          />
        </Suspense>
      )}
      {friendsOpen && user && (
        <Suspense
          fallback={
            <div className="modal-back">
              <p className="game-detail">正在加载球友与私信…</p>
            </div>
          }
        >
          <FriendsModal
            user={user}
            onClose={() => setFriendsOpen(false)}
            onBadgesChange={handleBadgesChange}
            onGameChanged={() => void loadGames()}
          />
        </Suspense>
      )}
      {profileOpen && user && (
        <ProfileCenter
          user={user}
          games={games}
          insights={userInsights}
          mode={mode}
          leavingId={leavingId}
          onClose={() => setProfileOpen(false)}
          onSignOut={() => {
            setProfileOpen(false);
            void handleSignOut();
          }}
          onLeave={(game) => void handleLeave(game)}
          onOpenGame={handleOpenGame}
          onProfileSaved={(nextUser) => {
            setUser(nextUser);
            void getProfile(nextUser)
              .then((profile) => setProfileDetails(profile))
              .catch(() => undefined);
            void listUserGameHistory(nextUser)
              .then((list) => setHistoryGames(list))
              .catch(() => undefined);
          }}
        />
      )}
      {poseOpen && (
        <Suspense
          fallback={
            <div className="modal-back">
              <p className="game-detail">正在加载姿态复盘…</p>
            </div>
          }
        >
          <PoseReviewModal onClose={() => setPoseOpen(false)} />
        </Suspense>
      )}
      {smartFillGame && user && (smartFillGame.sport ?? 'volleyball') === 'volleyball' && (
        <Suspense
          fallback={
            <div className="modal-back">
              <p className="game-detail">正在加载智能补人…</p>
            </div>
          }
        >
          <SmartFillModal
            user={user}
            game={smartFillGame}
            games={games}
            onClose={() => setSmartFillId(null)}
            onChanged={() => {
              handleBadgesChange();
              void loadGames();
            }}
          />
        </Suspense>
      )}
      <RefreshButton onRefresh={handleRefresh} refreshing={refreshing} />
      <Toast message={toast} />
    </main>
  );
}
