-- Alacena: esquema de base de datos para Supabase.
-- Pégalo completo en Supabase > SQL Editor > New query > Run.
-- Se puede ejecutar más de una vez sin romper nada.

-- 1) Miembros del hogar --------------------------------------------------
-- El primer usuario que se crea queda como 'editor' (quien escanea y edita).
-- Los siguientes quedan como 'viewer' (solo ven).
create table if not exists public.members (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email   text,
  role    text not null default 'viewer' check (role in ('editor', 'viewer'))
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.members (user_id, email, role)
  values (
    new.id,
    new.email,
    case when exists (select 1 from public.members) then 'viewer' else 'editor' end
  )
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Si ya creaste usuarios antes de ejecutar este script, quedan registrados aquí
-- (el más antiguo como editor, el resto como viewer).
insert into public.members (user_id, email, role)
select u.id, u.email,
       case when row_number() over (order by u.created_at) = 1 then 'editor' else 'viewer' end
from auth.users u
where not exists (select 1 from public.members m where m.user_id = u.id)
on conflict (user_id) do nothing;

-- Funciones auxiliares para las reglas de acceso
create or replace function public.is_member()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where user_id = auth.uid());
$$;

create or replace function public.is_editor()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where user_id = auth.uid() and role = 'editor');
$$;

-- 2) Productos ---------------------------------------------------------------
create table if not exists public.products (
  id          uuid primary key default gen_random_uuid(),
  barcode     text,
  name        text not null,
  brand       text not null default '',
  cat         text not null default 'despensa',
  unit        text not null default 'un',
  qty         numeric not null default 0 check (qty >= 0),
  min         numeric not null default 0 check (min >= 0),
  ideal       numeric not null default 0 check (ideal >= 0),
  loc         text not null default '',
  expiry      date,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  uuid references auth.users (id) default auth.uid()
);

-- Un código de barras identifica un solo producto
create unique index if not exists products_barcode_key
  on public.products (barcode) where barcode is not null and barcode <> '';

create or replace function public.touch_product()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  new.updated_by = auth.uid();
  return new;
end;
$$;

drop trigger if exists products_touch on public.products;
create trigger products_touch
  before update on public.products
  for each row execute function public.touch_product();

-- 3) Reglas de acceso (RLS) -----------------------------------------------
alter table public.members  enable row level security;
alter table public.products enable row level security;

drop policy if exists "members: ver propia fila" on public.members;
create policy "members: ver propia fila" on public.members
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "products: miembros leen" on public.products;
create policy "products: miembros leen" on public.products
  for select to authenticated using (public.is_member());

drop policy if exists "products: editores insertan" on public.products;
create policy "products: editores insertan" on public.products
  for insert to authenticated with check (public.is_editor());

drop policy if exists "products: editores modifican" on public.products;
create policy "products: editores modifican" on public.products
  for update to authenticated using (public.is_editor()) with check (public.is_editor());

drop policy if exists "products: editores borran" on public.products;
create policy "products: editores borran" on public.products
  for delete to authenticated using (public.is_editor());

-- 4) Ajuste atómico de cantidad (sumar o gastar sin pisar otros cambios) ----
create or replace function public.adjust_qty(p_id uuid, p_delta numeric)
returns numeric
language plpgsql
security invoker
as $$
declare new_qty numeric;
begin
  update public.products
     set qty = greatest(0, qty + p_delta)
   where id = p_id
   returning qty into new_qty;
  return new_qty;
end;
$$;

-- 5) Tiempo real ---------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'products'
  ) then
    alter publication supabase_realtime add table public.products;
  end if;
end $$;

grant usage on schema public to authenticated;
grant select on public.members to authenticated;
grant select, insert, update, delete on public.products to authenticated;
grant execute on function public.adjust_qty(uuid, numeric) to authenticated;


-- 6) Lista de compras manual (ver también supabase/migrations/002_lista_compras.sql)

-- 1) Productos que agregas a mano a la lista (aunque estén sobre su mínimo)
alter table public.products add column if not exists on_list boolean not null default false;
alter table public.products add column if not exists buy_qty numeric not null default 0 check (buy_qty >= 0);

-- 2) Cosas sueltas que no están en el inventario (por ejemplo "bolsas de basura")
create table if not exists public.shopping_extras (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) default auth.uid()
);

alter table public.shopping_extras enable row level security;

drop policy if exists "extras: miembros leen" on public.shopping_extras;
create policy "extras: miembros leen" on public.shopping_extras
  for select to authenticated using (public.is_member());

drop policy if exists "extras: editores insertan" on public.shopping_extras;
create policy "extras: editores insertan" on public.shopping_extras
  for insert to authenticated with check (public.is_editor());

drop policy if exists "extras: editores borran" on public.shopping_extras;
create policy "extras: editores borran" on public.shopping_extras
  for delete to authenticated using (public.is_editor());

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'shopping_extras'
  ) then
    alter publication supabase_realtime add table public.shopping_extras;
  end if;
end $$;

grant select, insert, delete on public.shopping_extras to authenticated;
