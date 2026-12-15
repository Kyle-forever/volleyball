import { describe, expect, it } from 'vitest';
import schema from '../../supabase/schema.sql?raw';

function functionBody(name: string): string {
  const start = schema.indexOf(`function public.${name}`);
  const end = schema.indexOf('$$;', start);
  return start >= 0 && end > start ? schema.slice(start, end) : '';
}

describe('数据库：报名函数的安全边界', () => {
  it('join_game 必须是 security definer——security invoker 时非主办人锁不了行，会被 RLS 过滤后误报球局不存在', () => {
    const body = functionBody('join_game');
    expect(body).toContain('security definer');
    expect(body).not.toContain('security invoker');
  });

  it('join_game 内部显式校验登录、球局状态与容量，不依赖 RLS', () => {
    const body = functionBody('join_game');
    expect(body).toContain('auth.uid()');
    expect(body).toContain("status = 'open'");
    expect(body).toContain('for update');
    expect(body).toContain('max_players');
    expect(body).toContain('请先登录');
  });

  it('definer 函数收回 PUBLIC / anon 的执行权限，只授给已登录用户', () => {
    expect(schema).toMatch(/revoke all on function public\.join_game\(uuid, text\) from public, anon;/);
    expect(schema).toMatch(/grant execute on function public\.join_game\(uuid, text\) to authenticated;/);
  });

  it('games 的 UPDATE 策略仍只允许主办人，锁行权限不通过放宽 RLS 获得', () => {
    expect(schema).toContain(
      'create policy "hosts update own games" on public.games for update to authenticated using (host_id = auth.uid())',
    );
  });
});
