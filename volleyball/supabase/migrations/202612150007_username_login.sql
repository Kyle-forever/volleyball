begin;

-- 账户名登录使用固定域名下的内部邮箱作为 Supabase Auth 身份；
-- profiles.username 保存展示/查询用的规范化账户名，并由唯一索引防止重复。
alter table public.profiles
  add column if not exists username text;

create unique index if not exists profiles_username_unique
  on public.profiles (lower(username))
  where username is not null;

create or replace function public.handle_new_user_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, nickname, username)
  values (
    new.id,
    coalesce(
      nullif(btrim(new.raw_user_meta_data ->> 'nickname'), ''),
      nullif(btrim(new.raw_user_meta_data ->> 'username'), ''),
      '球友'
    ),
    nullif(lower(btrim(new.raw_user_meta_data ->> 'username')), '')
  )
  on conflict (id) do update
    set username = coalesce(public.profiles.username, excluded.username);
  return new;
end;
$$;

alter function public.handle_new_user_profile() owner to postgres;
revoke all on function public.handle_new_user_profile() from public, anon, authenticated;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
  after insert on auth.users
  for each row execute function public.handle_new_user_profile();

notify pgrst, 'reload schema';
commit;
