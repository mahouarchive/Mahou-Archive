begin;

create table if not exists public.mahou_editors (
  user_id uuid primary key references auth.users(id) on delete cascade
);

create table if not exists public.mahou_series (
  id text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(id) <= 80),
  title text not null check (length(btrim(title)) between 1 and 180),
  subtitle text not null default '',
  cover text,
  published boolean not null default false
);

create table if not exists public.mahou_posts (
  id integer generated always as identity (start with 1000000 maxvalue 1999999) primary key,
  entry_key uuid not null unique,
  title text not null check (length(btrim(title)) between 1 and 180),
  body text not null default '' check (length(body) <= 100000),
  tags text[] not null default '{}',
  cover text,
  published boolean not null default false,
  published_at timestamptz,
  constraint mahou_post_publishable check (not published or (length(btrim(body)) > 0 and published_at is not null))
);

create table if not exists public.mahou_chapters (
  id integer generated always as identity (start with 2000000) primary key,
  entry_key uuid not null unique,
  series text not null check (series ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  number text not null check (length(btrim(number)) between 1 and 32),
  title text not null check (length(btrim(title)) between 1 and 180),
  language text not null check (length(btrim(language)) between 1 and 60),
  direction text not null check (direction in ('rtl', 'ltr')),
  pages jsonb not null default '[]'::jsonb check (jsonb_typeof(pages) = 'array'),
  cover text,
  published boolean not null default false,
  published_at timestamptz,
  constraint mahou_chapter_publishable check (not published or (pages <> '[]'::jsonb and published_at is not null))
);

create index if not exists mahou_chapters_series on public.mahou_chapters (series);

alter table public.mahou_editors enable row level security;
revoke all on public.mahou_editors from anon, authenticated;
grant select on public.mahou_editors to authenticated;

drop policy if exists "Read own editor membership" on public.mahou_editors;
create policy "Read own editor membership" on public.mahou_editors
  for select to authenticated using (user_id = (select auth.uid()));

do $$
declare table_name text;
begin
  foreach table_name in array array['mahou_series', 'mahou_posts', 'mahou_chapters']
  loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('revoke all on public.%I from anon, authenticated', table_name);
    execute format('grant select on public.%I to anon, authenticated', table_name);
    execute format('grant insert, update on public.%I to authenticated', table_name);
    execute format('drop policy if exists "Read published entries" on public.%I', table_name);
    execute format('create policy "Read published entries" on public.%I for select to anon, authenticated using (published)', table_name);
    execute format('drop policy if exists "Editors manage entries" on public.%I', table_name);
    execute format(
      'create policy "Editors manage entries" on public.%I for all to authenticated
       using (exists (select 1 from public.mahou_editors where user_id = (select auth.uid())))
       with check (exists (select 1 from public.mahou_editors where user_id = (select auth.uid())))',
      table_name
    );
  end loop;
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('mahou-media', 'mahou-media', true, 6291456,
  array['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif'])
on conflict (id) do nothing;

drop policy if exists "Editors upload Mahou images" on storage.objects;
create policy "Editors upload Mahou images" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'mahou-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (select 1 from public.mahou_editors where user_id = (select auth.uid()))
  );

commit;

-- After creating a user under Authentication > Users, run the following
-- statement with that user's actual UUID.
-- insert into public.mahou_editors (user_id) values ('EDITOR_USER_UUID') on conflict do nothing;
