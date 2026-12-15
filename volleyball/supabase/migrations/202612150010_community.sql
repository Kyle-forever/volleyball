-- 球友社区：论坛帖子/评论/点赞、好友关系、私信
begin;

create table if not exists public.forum_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  sport text check (sport in ('volleyball', 'football', 'basketball', 'tableTennis', 'tennis', 'badminton')),
  title text not null check (char_length(btrim(title)) between 2 and 80),
  body text not null check (char_length(btrim(body)) between 2 and 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists forum_posts_created_at_idx on public.forum_posts (created_at desc);
create index if not exists forum_posts_author_id_idx on public.forum_posts (author_id);

create table if not exists public.forum_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.forum_posts(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 500),
  created_at timestamptz not null default now()
);

create index if not exists forum_comments_post_id_idx on public.forum_comments (post_id, created_at);

create table if not exists public.forum_post_likes (
  post_id uuid not null references public.forum_posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  addressee_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  constraint friendships_not_self check (requester_id <> addressee_id),
  constraint friendships_unique_pair unique (requester_id, addressee_id)
);

create unique index if not exists friendships_pair_unique_idx
  on public.friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));
create index if not exists friendships_requester_idx on public.friendships (requester_id);
create index if not exists friendships_addressee_idx on public.friendships (addressee_id);

create table if not exists public.direct_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 500),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  constraint direct_messages_not_self check (sender_id <> recipient_id)
);

create index if not exists direct_messages_pair_idx
  on public.direct_messages (least(sender_id, recipient_id), greatest(sender_id, recipient_id), created_at);

alter table public.forum_posts enable row level security;
alter table public.forum_comments enable row level security;
alter table public.forum_post_likes enable row level security;
alter table public.friendships enable row level security;
alter table public.direct_messages enable row level security;

grant select on public.forum_posts, public.forum_comments, public.forum_post_likes to anon, authenticated;
grant select, insert, update, delete on public.forum_posts to authenticated;
grant select, insert, delete on public.forum_comments to authenticated;
grant select, insert, delete on public.forum_post_likes to authenticated;
grant select, insert, update, delete on public.friendships to authenticated;
grant select, insert on public.direct_messages to authenticated;
revoke update on public.direct_messages from authenticated;
grant update (read_at) on public.direct_messages to authenticated;

drop policy if exists "forum posts readable by everyone" on public.forum_posts;
drop policy if exists "auth users create forum posts" on public.forum_posts;
drop policy if exists "authors update forum posts" on public.forum_posts;
drop policy if exists "authors delete forum posts" on public.forum_posts;

create policy "forum posts readable by everyone" on public.forum_posts
  for select using (true);

create policy "auth users create forum posts" on public.forum_posts
  for insert to authenticated
  with check (author_id = auth.uid());

create policy "authors update forum posts" on public.forum_posts
  for update to authenticated
  using (author_id = auth.uid())
  with check (author_id = auth.uid());

create policy "authors delete forum posts" on public.forum_posts
  for delete to authenticated
  using (author_id = auth.uid());

drop policy if exists "forum comments readable by everyone" on public.forum_comments;
drop policy if exists "auth users create forum comments" on public.forum_comments;
drop policy if exists "authors delete forum comments" on public.forum_comments;

create policy "forum comments readable by everyone" on public.forum_comments
  for select using (true);

create policy "auth users create forum comments" on public.forum_comments
  for insert to authenticated
  with check (author_id = auth.uid());

create policy "authors delete forum comments" on public.forum_comments
  for delete to authenticated
  using (author_id = auth.uid());

drop policy if exists "forum likes readable by everyone" on public.forum_post_likes;
drop policy if exists "auth users like forum posts" on public.forum_post_likes;
drop policy if exists "users remove own forum likes" on public.forum_post_likes;

create policy "forum likes readable by everyone" on public.forum_post_likes
  for select using (true);

create policy "auth users like forum posts" on public.forum_post_likes
  for insert to authenticated
  with check (user_id = auth.uid());

create policy "users remove own forum likes" on public.forum_post_likes
  for delete to authenticated
  using (user_id = auth.uid());

drop policy if exists "friendships visible to participants" on public.friendships;
drop policy if exists "auth users send friend requests" on public.friendships;
drop policy if exists "addressees respond to friend requests" on public.friendships;
drop policy if exists "participants delete friendships" on public.friendships;

create policy "friendships visible to participants" on public.friendships
  for select to authenticated
  using (requester_id = auth.uid() or addressee_id = auth.uid());

create policy "auth users send friend requests" on public.friendships
  for insert to authenticated
  with check (requester_id = auth.uid() and status = 'pending');

create policy "addressees respond to friend requests" on public.friendships
  for update to authenticated
  using (addressee_id = auth.uid() and status = 'pending')
  with check (addressee_id = auth.uid() and status in ('pending', 'accepted'));

create policy "participants delete friendships" on public.friendships
  for delete to authenticated
  using (requester_id = auth.uid() or addressee_id = auth.uid());

drop policy if exists "direct messages visible to participants" on public.direct_messages;
drop policy if exists "friends send direct messages" on public.direct_messages;
drop policy if exists "recipients mark direct messages read" on public.direct_messages;

create policy "direct messages visible to participants" on public.direct_messages
  for select to authenticated
  using (sender_id = auth.uid() or recipient_id = auth.uid());

create policy "friends send direct messages" on public.direct_messages
  for insert to authenticated
  with check (
    sender_id = auth.uid()
    and exists (
      select 1
      from public.friendships f
      where f.status = 'accepted'
        and (
          (f.requester_id = auth.uid() and f.addressee_id = recipient_id)
          or (f.requester_id = recipient_id and f.addressee_id = auth.uid())
        )
    )
  );

create policy "recipients mark direct messages read" on public.direct_messages
  for update to authenticated
  using (recipient_id = auth.uid())
  with check (recipient_id = auth.uid());

notify pgrst, 'reload schema';
commit;
