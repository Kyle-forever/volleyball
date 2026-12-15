import { supabase } from './games';

export type GameManagementAction = { type: 'kick' | 'transfer'; playerId: string } | { type: 'disband' };

export async function manageGame(gameId: string, action: GameManagementAction): Promise<void> {
  if (!supabase) throw new Error('房主管理需要云端连接');
  const { error } = await supabase.rpc('manage_game', {
    p_game_id: gameId,
    p_action: action.type,
    p_player_id: action.type === 'disband' ? null : action.playerId,
  });
  if (error?.code === 'PGRST202') throw new Error('房主管理尚未在数据库启用');
  if (error) throw new Error(error.message);
}
