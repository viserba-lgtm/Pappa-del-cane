-- Pappa del cane: schema Supabase.
-- Da incollare in Supabase > SQL Editor > New query > Run (una volta sola).
-- Poi: Authentication > Sign In / Providers > abilita "Allow anonymous sign-ins".

create extension if not exists pgcrypto;

create table if not exists public.families (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  join_code text not null default encode(gen_random_bytes(12), 'hex'),
  created_at timestamptz not null default now()
);

create table if not exists public.members (
  family_id uuid not null references public.families on delete cascade,
  user_id uuid not null default auth.uid(),
  display_name text not null,
  role text not null default 'sostituto' check (role in ('principale', 'sostituto')),
  joined_at timestamptz not null default now(),
  primary key (family_id, user_id)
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
  by_user uuid default auth.uid(),
  cancelled boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists events_family_day on public.events (family_id, day);

-- chi è membro di una famiglia
create or replace function public.is_member(f uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where family_id = f and user_id = auth.uid());
$$;

alter table public.families enable row level security;
alter table public.members  enable row level security;
alter table public.plans    enable row level security;
alter table public.events   enable row level security;

drop policy if exists fam_read on public.families;
create policy fam_read on public.families for select using (public.is_member(id));

drop policy if exists mem_read on public.members;
create policy mem_read on public.members for select using (public.is_member(family_id));

drop policy if exists plan_rw on public.plans;
create policy plan_rw on public.plans for all using (public.is_member(family_id)) with check (public.is_member(family_id));

drop policy if exists ev_read on public.events;
create policy ev_read on public.events for select using (public.is_member(family_id));
drop policy if exists ev_ins on public.events;
create policy ev_ins on public.events for insert with check (public.is_member(family_id));
drop policy if exists ev_upd on public.events;
create policy ev_upd on public.events for update using (public.is_member(family_id)) with check (public.is_member(family_id));

-- crea la famiglia (chi la crea è "principale")
create or replace function public.create_family(p_name text, p_display_name text, p_plan jsonb)
returns table (f_id uuid, f_code text)
language plpgsql security definer set search_path = public as $$
declare fam families;
begin
  if auth.uid() is null then raise exception 'non autenticato'; end if;
  insert into families (name) values (p_name) returning * into fam;
  insert into members (family_id, user_id, display_name, role) values (fam.id, auth.uid(), p_display_name, 'principale');
  insert into plans (family_id, data) values (fam.id, p_plan);
  return query select fam.id, fam.join_code;
end $$;

-- entra con il link (id + codice); restituisce il nome della famiglia
create or replace function public.join_family(p_family uuid, p_code text, p_display_name text)
returns text
language plpgsql security definer set search_path = public as $$
declare fam families;
begin
  if auth.uid() is null then raise exception 'non autenticato'; end if;
  select * into fam from families where id = p_family and join_code = p_code;
  if not found then return null; end if;
  insert into members (family_id, user_id, display_name)
    values (fam.id, auth.uid(), p_display_name)
    on conflict (family_id, user_id) do update set display_name = excluded.display_name;
  return fam.name;
end $$;

revoke all on function public.create_family(text, text, jsonb) from public, anon;
revoke all on function public.join_family(uuid, text, text) from public, anon;
grant execute on function public.create_family(text, text, jsonb) to authenticated;
grant execute on function public.join_family(uuid, text, text) to authenticated;

-- aggiornamenti in tempo reale
alter publication supabase_realtime add table public.events, public.plans;
