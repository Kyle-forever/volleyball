import type { Plan } from './types';

/**
 * 开场执行：签到 → 逐局执行 → 复盘。
 *
 * 这一层回答“球局真的打完了吗”，只做纯计算，不碰网络和 DOM：
 *  - 签到结果决定“实际到场人数”，从而触发方案重算（这也是 replan 的一个触发源）；
 *  - 每局的开始/结束/跳过都留痕，复盘才能算出“谁上了几局、等了多久”；
 *  - 复盘结论全部由规则生成，可解释、可复现，不依赖大模型。
 */

export type SessionStatus = 'checkin' | 'running' | 'finished';

export interface RoundLog {
  /** 对应 plan.rotation 里的局次索引。 */
  index: number;
  startedAt: string;
  endedAt: string | null;
  skipped: boolean;
}

export interface SessionState {
  gameId: string;
  /** 启动执行时锁定的方案指纹，用于发现“执行中途方案被改过”。 */
  planSignature: string;
  status: SessionStatus;
  /** playerId -> 是否到场。缺省视为到场：报名即视为会来，没来才手动点掉。 */
  attendance: Record<string, boolean>;
  rounds: RoundLog[];
  startedAt: string | null;
  finishedAt: string | null;
}

export function createSession(gameId: string, plan: Plan, playerIds: string[]): SessionState {
  const attendance: Record<string, boolean> = {};
  for (const id of playerIds) attendance[id] = true;
  return {
    gameId,
    planSignature: plan.signature,
    status: 'checkin',
    attendance,
    rounds: [],
    startedAt: null,
    finishedAt: null,
  };
}

export function isPresent(session: SessionState, playerId: string): boolean {
  return session.attendance[playerId] !== false;
}

export function presentIds(session: SessionState, allIds: string[]): string[] {
  return allIds.filter((id) => isPresent(session, id));
}

export function absentIds(session: SessionState, allIds: string[]): string[] {
  return allIds.filter((id) => !isPresent(session, id));
}

/** 点一下切换到场状态；已开始的球局不允许再改签到，避免复盘口径漂移。 */
export function toggleAttendance(session: SessionState, playerId: string): SessionState {
  if (session.status === 'finished') return session;
  const next = { ...session.attendance, [playerId]: !isPresent(session, playerId) };
  return { ...session, attendance: next };
}

export function setAllAttendance(session: SessionState, playerIds: string[], present: boolean): SessionState {
  if (session.status === 'finished') return session;
  const attendance = { ...session.attendance };
  for (const id of playerIds) attendance[id] = present;
  return { ...session, attendance };
}

export function openRound(session: SessionState): RoundLog | null {
  for (let index = session.rounds.length - 1; index >= 0; index -= 1) {
    const log = session.rounds[index];
    if (log && log.endedAt === null && !log.skipped) return log;
  }
  return null;
}

export function nextRoundIndex(session: SessionState, plan: Plan): number | null {
  const done = new Set(session.rounds.map((log) => log.index));
  const next = plan.rotation.find((round) => !done.has(round.index));
  return next ? next.index : null;
}

export function executedRounds(session: SessionState): RoundLog[] {
  return session.rounds.filter((log) => !log.skipped);
}

/**
 * 开局：把“签到完成”变成“执行中”。
 * 没有可执行的局次或已结束时不改变状态，由界面提示而不是抛异常。
 */
export function startRound(session: SessionState, plan: Plan, now = new Date()): SessionState {
  if (session.status === 'finished' || openRound(session)) return session;
  const index = nextRoundIndex(session, plan);
  if (index === null) return session;
  return {
    ...session,
    status: 'running',
    startedAt: session.startedAt ?? now.toISOString(),
    rounds: [...session.rounds, { index, startedAt: now.toISOString(), endedAt: null, skipped: false }],
  };
}

export function finishRound(session: SessionState, now = new Date()): SessionState {
  const open = openRound(session);
  if (!open) return session;
  return {
    ...session,
    rounds: session.rounds.map((log) => (log.index === open.index ? { ...log, endedAt: now.toISOString() } : log)),
  };
}

/** 跳过：天气突变、场地被占这类情况也要留痕，复盘时能算出少打了多久。 */
export function skipRound(session: SessionState, plan: Plan, now = new Date()): SessionState {
  if (session.status === 'finished' || openRound(session)) return session;
  const index = nextRoundIndex(session, plan);
  if (index === null) return session;
  return {
    ...session,
    status: 'running',
    startedAt: session.startedAt ?? now.toISOString(),
    rounds: [...session.rounds, { index, startedAt: now.toISOString(), endedAt: now.toISOString(), skipped: true }],
  };
}

export function finishSession(session: SessionState, now = new Date()): SessionState {
  if (session.status === 'finished') return session;
  const closed = session.rounds.map((log) =>
    log.endedAt === null && !log.skipped ? { ...log, endedAt: now.toISOString() } : log,
  );
  return { ...session, status: 'finished', rounds: closed, finishedAt: now.toISOString() };
}

/* ------------------------------------------------------------------ */
/* 复盘                                                                */
/* ------------------------------------------------------------------ */

export interface PlayerTally {
  id: string;
  name: string;
  teamId: string;
  present: boolean;
  played: number;
  rested: number;
  waitedMinutes: number;
}

export interface ReviewSummary {
  registered: number;
  present: number;
  noShows: string[];
  plannedRounds: number;
  executedRounds: number;
  skippedRounds: number;
  matches: number;
  /** 到场球友里上场局数的最大差值，0 表示完全均衡。 */
  fairnessSpread: number;
  /** 上场人次 /（到场人数 × 已执行局数），越接近 1 说明场地越满。 */
  utilization: number;
  averageWaitMinutes: number;
  planChanged: boolean;
  tallies: PlayerTally[];
  suggestions: string[];
}

function roundMinutes(plan: Plan): number {
  const first = plan.rotation[0];
  if (!first) return 15;
  const start = new Date(first.startISO).getTime();
  const end = new Date(first.endISO).getTime();
  const minutes = Math.round((end - start) / 60_000);
  return Number.isFinite(minutes) && minutes > 0 ? minutes : 15;
}

function teamSize(plan: Plan, teamId: string): number {
  const team = plan.teams.find((item) => item.id === teamId);
  return team ? team.players.length : 0;
}

export function summarize(session: SessionState, plan: Plan): ReviewSummary {
  const perRound = roundMinutes(plan);
  const executed = executedRounds(session);
  const skipped = session.rounds.filter((log) => log.skipped);

  const tallies: PlayerTally[] = [];
  for (const team of plan.teams) {
    for (const player of team.players) {
      const present = isPresent(session, player.id);
      let played = 0;
      let rested = 0;
      if (present) {
        for (const log of executed) {
          const round = plan.rotation.find((item) => item.index === log.index);
          if (!round) continue;
          const playing = round.matches.some((match) => match.home === team.id || match.away === team.id);
          if (playing) played += 1;
          else rested += 1;
        }
      }
      tallies.push({
        id: player.id,
        name: player.name,
        teamId: team.id,
        present,
        played,
        rested,
        waitedMinutes: rested * perRound,
      });
    }
  }

  const presentTallies = tallies.filter((tally) => tally.present);
  const playedCounts = presentTallies.map((tally) => tally.played);
  const maxPlayed = playedCounts.length > 0 ? Math.max(...playedCounts) : 0;
  const minPlayed = playedCounts.length > 0 ? Math.min(...playedCounts) : 0;
  const fairnessSpread = maxPlayed - minPlayed;

  let slots = 0;
  for (const log of executed) {
    const round = plan.rotation.find((item) => item.index === log.index);
    if (!round) continue;
    for (const match of round.matches) slots += teamSize(plan, match.home) + teamSize(plan, match.away);
  }
  const capacity = presentTallies.length * executed.length;
  const utilization = capacity > 0 ? Math.min(1, slots / capacity) : 0;
  const totalWait = presentTallies.reduce((acc, tally) => acc + tally.waitedMinutes, 0);
  const averageWaitMinutes = presentTallies.length > 0 ? Math.round(totalWait / presentTallies.length) : 0;

  const noShows = tallies.filter((tally) => !tally.present).map((tally) => tally.name);
  const matches = executed.reduce((acc, log) => {
    const round = plan.rotation.find((item) => item.index === log.index);
    return acc + (round ? round.matches.length : 0);
  }, 0);

  const suggestions: string[] = [];
  if (noShows.length > 0) {
    suggestions.push(
      `${noShows.length} 人报名未到场（${noShows.slice(0, 3).join('、')}），下次可在开赛前 2 小时发确认提醒`,
    );
  }
  if (executed.length >= 2 && fairnessSpread >= 2) {
    suggestions.push(`上场次数不均衡：最多 ${maxPlayed} 局、最少 ${minPlayed} 局，建议减少队伍数或延长单局时长`);
  } else if (executed.length >= 2 && fairnessSpread <= 1) {
    suggestions.push('轮换公平：到场球友的上场次数差不超过 1 局');
  }
  if (executed.length < plan.rotation.length) {
    suggestions.push(`本次完成 ${executed.length}/${plan.rotation.length} 局，剩余局次可留到下次或延长时长`);
  }
  if (skipped.length > 0) {
    suggestions.push(`${skipped.length} 局被跳过（天气或场地原因），复盘按实际开打的局次计算`);
  }
  if (presentTallies.length > 0 && utilization > 0 && utilization < 0.75) {
    suggestions.push(
      `场地利用率 ${Math.round(utilization * 100)}%，平均每局有 ${Math.round(
        (1 - utilization) * presentTallies.length,
      )} 个空位，补人或减队都能打得更满`,
    );
  }
  if (session.planSignature !== plan.signature) {
    suggestions.push('开场后方案被修改过，复盘以当前方案的分队为准');
  }
  if (suggestions.length === 0) suggestions.push('这场球执行得比较顺，没有需要调整的地方');

  return {
    registered: tallies.length,
    present: presentTallies.length,
    noShows,
    plannedRounds: plan.rotation.length,
    executedRounds: executed.length,
    skippedRounds: skipped.length,
    matches,
    fairnessSpread,
    utilization,
    averageWaitMinutes,
    planChanged: session.planSignature !== plan.signature,
    tallies,
    suggestions,
  };
}

/** 复盘里“下次怎么发”的建议：用本次到场的真实规模，而不是当初的目标人数。 */
export function recommendNextSize(summary: ReviewSummary): number {
  if (summary.present === 0) return 0;
  return summary.present;
}
