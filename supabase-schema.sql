-- Pappa del cane: schema Supabase (una volta sola, da SQL Editor o con il connettore).
-- Niente account: si entra con il link della famiglia (id + codice segreto).
-- Le tabelle non sono leggibili direttamente: tutto passa da funzioni che
-- controllano il codice della famiglia.

create extension if not exists pgcrypto;

create table if not exists public.families (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  code text not null default encode(gen_random_bytes(12), 'hex'),
  created_at timestamptz not null default now()
);

create table if not exists public.members (
  family_id uuid not null references public.families on delete cascade,
  name text not null,
  role text not null default 'sostituto' check (role in ('principale', 'sostituto')),
  joined_at timestamptz not null default now(),
  primary key (family_id, name)
);

create table if not exists public.plans (
  family_id uuid primary key references public.families on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.events (
  id uuid primary key,
  family_id uuid not null references public.families on delete cascade,
  kind text not null check (kind in ('meal', 'note', 'extra', 'thaw')),
  day date not null,
  slot int,
  data jsonb not null default '{}',
  by_name text not null,
  cancelled boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists events_family_day on public.events (family_id, day);

-- nessun accesso diretto alle tabelle
alter table public.families enable row level security;
alter table public.members  enable row level security;
alter table public.plans    enable row level security;
alter table public.events   enable row level security;

-- controllo del link della famiglia
create or replace function public._fam_ok(p_family uuid, p_code text) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from families where id = p_family and code = p_code) then
    raise exception 'Link della famiglia non valido' using errcode = '28000';
  end if;
end $$;

create or replace function public.create_family(p_name text, p_display_name text, p_plan jsonb)
returns table (f_id uuid, f_code text)
language plpgsql security definer set search_path = public as $$
declare fam families;
begin
  insert into families (name) values (left(p_name, 80)) returning * into fam;
  insert into members (family_id, name, role) values (fam.id, left(p_display_name, 40), 'principale');
  insert into plans (family_id, data) values (fam.id, p_plan);
  return query select fam.id, fam.code;
end $$;

create or replace function public.join_family(p_family uuid, p_code text, p_display_name text)
returns text
language plpgsql security definer set search_path = public as $$
declare n text;
begin
  perform _fam_ok(p_family, p_code);
  insert into members (family_id, name) values (p_family, left(p_display_name, 40)) on conflict do nothing;
  select name into n from families where id = p_family;
  return n;
end $$;

create or replace function public.get_state(p_family uuid, p_code text, p_since date)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform _fam_ok(p_family, p_code);
  return jsonb_build_object(
    'plan', (select data from plans where family_id = p_family),
    'members', coalesce((select jsonb_agg(jsonb_build_object('display_name', name, 'role', role) order by joined_at) from members where family_id = p_family), '[]'),
    'events', coalesce((select jsonb_agg(to_jsonb(e) - 'family_id' order by e.created_at) from events e where e.family_id = p_family and e.day >= p_since), '[]')
  );
end $$;

create or replace function public.save_plan(p_family uuid, p_code text, p_plan jsonb)
returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _fam_ok(p_family, p_code);
  insert into plans (family_id, data) values (p_family, p_plan)
    on conflict (family_id) do update set data = excluded.data, updated_at = now();
end $$;

create or replace function public.add_event(p_family uuid, p_code text, p_event jsonb)
returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _fam_ok(p_family, p_code);
  insert into events (id, family_id, kind, day, slot, data, by_name, cancelled, created_at)
  values ((p_event->>'id')::uuid, p_family, p_event->>'kind', (p_event->>'day')::date,
          (p_event->>'slot')::int, coalesce(p_event->'data', '{}'), left(p_event->>'by_name', 40),
          coalesce((p_event->>'cancelled')::boolean, false), coalesce((p_event->>'created_at')::timestamptz, now()))
  on conflict (id) do update set cancelled = excluded.cancelled;
end $$;

create or replace function public.cancel_event(p_family uuid, p_code text, p_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _fam_ok(p_family, p_code);
  update events set cancelled = true where id = p_id and family_id = p_family;
end $$;

-- solo queste funzioni sono raggiungibili dall'app
revoke all on all tables in schema public from anon, authenticated;
revoke all on function public._fam_ok(uuid, text) from public, anon, authenticated;
grant execute on function public.create_family(text, text, jsonb) to anon, authenticated;
grant execute on function public.join_family(uuid, text, text) to anon, authenticated;
grant execute on function public.get_state(uuid, text, date) to anon, authenticated;
grant execute on function public.save_plan(uuid, text, jsonb) to anon, authenticated;
grant execute on function public.add_event(uuid, text, jsonb) to anon, authenticated;
grant execute on function public.cancel_event(uuid, text, uuid) to anon, authenticated;
