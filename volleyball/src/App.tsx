import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { AuthModal } from './components/AuthModal';
import { GameList } from './components/GameList';
import { Header } from './components/Header';
import { Planner } from './components/Planner';
import { Toast } from './components/Toast';
import { WeatherCard } from './components/WeatherCard';
import {
  createGame,
  dataMode,
  getSessionUser,
  joinGame,
  leaveGame,
  listGames,
  onAuthChange,
  signIn,
  signOut,
  signUp,
  subscribeGames,
  type DataMode,
  type Game,
  type SessionUser,
} from './data/games';
import { manageGame, type GameManagementAction } from './data/gameManagement';
import { parseIntent } from './data/intent';
import { fetchForecast, type CurrentWeather } from './data/weather';
import { createDefaultDraft, sportDefaults, validateDraft } from './domain/draft';
import { diffPlans } from './domain/diff';
import { mergeIntent, type IntentResult } from './domain/intent';
import { buildPlan, mergePlayers } from './domain/plan';
import {
  VOLLEYBALL_SIGNUP_POSITIONS,
  type Draft,
  type PlayerInput,
  type Plan,
  type PositionId,
} from './domain/types';
import { assessWeather, findAlternativeWindows, sliceWindow, type HourlySeries } from './domain/weather';

const GameChat = lazy(() => import('./components/GameChat'));
const GameDetails = lazy(() => import('./components/GameDetails'));

function gameFromLocation() {
  const hash = new URLSearchParams(typeof window === 'undefined' ? '' : window.location.hash.slice(1));
  return { id: hash.get('game'), chat: hash.get('chat') === '1' };
}

export default function App() {
  const [draft, setDraft] = useState<Draft>(() => createDefaultDraft());
  const [intent, setIntent] = useState<IntentResult | null>(null);
  const [parsing, setParsing] = useState(false);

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

  const [user, setUser] = useState<SessionUser | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [toast, setToast] = useState('');

  const [series, setSeries] = useState<HourlySeries | null>(null);
  const [current, setCurrent] = useState<CurrentWeather | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(true);
  const [weatherError, setWeatherError] = useState('');

  const notify = useCallback((message: string) => setToast(message), []);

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
    void getSessionUser().then(setUser);
    return onAuthChange(setUser);
  }, []);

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

  const loadWeather = useCallback(async () => {
    setWeatherLoading(true);
    setWeatherError('');
    try {
      const forecast = await fetchForecast();
      setSeries(forecast.series);
      setCurrent(forecast.current);
    } catch (cause) {
      setWeatherError(cause instanceof Error ? cause.message : '天气加载失败');
    } finally {
      setWeatherLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWeather();
  }, [loadWeather]);

  const activeGame = useMemo(
    () => games.find((game) => game.id === activeGameId) ?? null,
    [games, activeGameId],
  );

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
      skill: 3,
      source: 'registration' as const,
    }));
  }, [activeGame]);

  const players = useMemo(() => mergePlayers(draft, registeredPlayers), [draft, registeredPlayers]);
  const plan = useMemo(() => buildPlan({ draft, players }), [draft, players]);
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
      const sport = patch.sport;
      if (sport && sport !== (draft.sport ?? 'volleyball')) {
        setActiveGameId(null);
        setBaseline(null);
        setIntent(null);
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

  const handleParse = useCallback(
    async (text: string) => {
      setParsing(true);
      try {
        const result = await parseIntent(text, new Date(), draft.sport);
        setIntent(result);
        const sport = result.patch.sport ?? draft.sport ?? 'volleyball';
        if (sport !== (draft.sport ?? 'volleyball')) {
          setActiveGameId(null);
          setBaseline(null);
        }
        setDraft((previous) => {
          const base =
            sport === (previous.sport ?? 'volleyball') ? previous : { ...previous, ...sportDefaults(sport) };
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
    [notify, draft.sport],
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
          venue: game.venue ?? '',
          indoor: game.indoor ?? false,
          racketFormat: game.racketFormat,
        }));
        setActiveGameId(game.id);
        setBaseline(null);
        setIntent(null);
        await loadGames();
      } catch (cause) {
        notify(cause instanceof Error ? cause.message : '报名失败');
      } finally {
        setJoiningId(null);
      }
    },
    [user, notify, loadGames],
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
                  registrations: item.registrations.filter(
                    (registration) => registration.playerId !== user.id,
                  ),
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
      if (mode !== 'cloud' || !user || game.hostId !== user.id) {
        notify('只有当前房主可以管理球局');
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
              const registrations = item.registrations.filter(
                (player) => player.playerId !== action.playerId,
              );
              return {
                ...item,
                registrations,
                status:
                  item.status === 'full' && registrations.length < item.maxPlayers ? 'open' : item.status,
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

  const handleAuth = useCallback(
    async (authMode: 'signin' | 'signup', email: string, password: string, nickname: string) => {
      if (authMode === 'signup') await signUp(email, password, nickname);
      else await signIn(email, password);
      const next = await getSessionUser();
      setUser(next);
      notify(authMode === 'signup' ? '注册并登录成功' : '登录成功');
    },
    [notify],
  );

  const handleSignOut = useCallback(async () => {
    await signOut();
    setUser(null);
    notify('已退出登录');
  }, [notify]);

  const detailGame = games.find((game) => game.id === detailId) ?? null;

  return (
    <main className="shell">
      <Header
        user={user}
        mode={mode}
        onAuth={() => setAuthOpen(true)}
        onSignOut={() => void handleSignOut()}
      />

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
        <Suspense fallback={<p className="game-detail">正在加载球局…</p>}>
          <GameDetails
            key={detailId}
            game={detailGame}
            loading={!gamesLoaded}
            userId={user?.id}
            joining={joiningId === detailId}
            leaving={leavingId === detailId}
            onLeave={(game) => void handleLeave(game)}
            manage={mode === 'cloud' ? handleManage : undefined}
            forecast={series}
            onJoin={(game, positions) => void handleJoin(game, positions)}
          />
        </Suspense>
      )}

      <div hidden={Boolean(detailId)}>
        <section className="hero">
          <div className="headline">
            <div className="eyebrow">今晚，去碰个球</div>
            <h1>
              附近有球局，
              <br />
              就差一个你。
            </h1>
            <p>一句话说清想怎么打，AI 结合风况、人数和位置偏好，给出可改可执行的组局方案。</p>
            <div className="courtmark" />
          </div>
          {draft.indoor ? (
            <div className="tile">已选室内场地，无需参考室外天气。</div>
          ) : (
            <WeatherCard
              current={current}
              assessment={assessment}
              loading={weatherLoading}
              error={weatherError}
              alternatives={alternatives}
              onRefresh={() => void loadWeather()}
              onPickTime={(iso) => handleDraftChange({ startsAt: iso })}
            />
          )}
        </section>

        <GameList games={games} />

        <section id="planner">
          <div className="section-head">
            <div>
              <h2>AI 组局参谋</h2>
              <small>结合天气、人数、场地与位置偏好，生成可解释、可修改的组局方案</small>
            </div>
            <small>建议可修改，由组织者确认后才发布</small>
          </div>
          <Planner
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
            onAcceptChanges={() => {
              setBaseline(plan);
              notify('已按新方案更新');
            }}
            onPublish={() => void handlePublish()}
          />
        </section>

        <section className="lower">
          <div
            className="tile"
            role="button"
            tabIndex={0}
            onClick={() => notify('动作复盘：上传视频做姿势提示，列入下一阶段')}
            onKeyDown={(event) =>
              event.key === 'Enter' && notify('动作复盘：上传视频做姿势提示，列入下一阶段')
            }
          >
            <div>
              <h3>练完了？复盘一个动作</h3>
              <p>上传垫球或发球视频，看看关键姿势提示</p>
            </div>
            <span className="arrow">↗</span>
          </div>
          <div
            className="tile"
            role="button"
            tabIndex={0}
            onClick={() => document.getElementById('planner')?.scrollIntoView({ behavior: 'smooth' })}
            onKeyDown={(event) =>
              event.key === 'Enter' &&
              document.getElementById('planner')?.scrollIntoView({ behavior: 'smooth' })
            }
          >
            <div>
              <h3>还没找到合适的局？</h3>
              <p>选时间、场地和人数，叫上附近球友</p>
            </div>
            <span className="arrow">＋</span>
          </div>
        </section>

        <footer className="footer">
          <span>野球局 · 把一句约球想法变成一场打得成的球</span>
          <span>天气来自 Open-Meteo；球局数据来自 {mode === 'cloud' ? 'Supabase' : '本地演示存储'}</span>
        </footer>
      </div>

      {authOpen && <AuthModal onClose={() => setAuthOpen(false)} onSubmit={handleAuth} />}
      <Toast message={toast} />
    </main>
  );
}
