-- 社区提醒：记录用户最后一次查看“我的帖子评论消息”的时间
begin;

create table if not exists public.community_comment_reads (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  last_read_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.community_comment_reads enable row level security;

revoke all on table public.community_comment_reads from anon;
grant select, insert, update on table public.community_comment_reads to authenticated;

drop policy if exists "users read own community notification state" on public.community_comment_reads;
drop policy if exists "users create own community notification state" on public.community_comment_reads;
drop policy if exists "users update own community notification state" on public.community_comment_reads;

create policy "users read own community notification state" on public.community_comment_reads
  for select to authenticated
  using (user_id = auth.uid());

create policy "users create own community notification state" on public.community_comment_reads
  for insert to authenticated
  with check (user_id = auth.uid());

create policy "users update own community notification state" on public.community_comment_reads
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

notify pgrst, 'reload schema';
commit;
