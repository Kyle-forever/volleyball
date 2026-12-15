/**
 * 数据层错误文案。
 * 单独放一个模块是为了让它保持纯函数、可单测，不依赖 Supabase 客户端。
 */

/** 把 join_game RPC 抛出的数据库异常翻译成用户能看懂的话。 */
export function friendlyJoinError(message: string): string {
  if (message.includes('已满')) return '球局已满';
  if (message.includes('不存在') || message.includes('已关闭')) return '这个球局已关闭或不存在，刷新后再试';
  if (message.includes('登录')) return '请先登录再报名';
  if (message.includes('duplicate') || message.includes('重复')) return '你已经报名了';
  return message;
}
