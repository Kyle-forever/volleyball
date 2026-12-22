import { supabase } from './games';
import type { GameEditInput } from '../domain/gameEdit';

export type GameManagementAction =
  { type: 'kick' | 'transfer'; playerId: string } | { type: 'disband' } | ({ type: 'update' } & GameEditInput);

export async function manageGame(gameId: string, action: GameManagementAction): Promise<void> {
  if (!supabase) throw new Error('房主管理需要云端连接');
  if (action.type === 'update') throw new Error('请使用 updateGameDetails 修改时间地点');
  const { error } = await supabase.rpc('manage_game', {
    p_game_id: gameId,
    p_action: action.type,
    p_player_id: action.type === 'disband' ? null : action.playerId,
  });
  if (error?.code === 'PGRST202') throw new Error('房主管理尚未在数据库启用');
  if (error) throw new Error(error.message);
}
