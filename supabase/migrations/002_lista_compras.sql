-- Actualización: lista de compras manual.
-- Pégala en Supabase > SQL Editor > New query > Run. Se puede ejecutar más de una vez.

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
