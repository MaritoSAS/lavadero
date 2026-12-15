-- ============================================================================
-- Lavadero — Esquema PostgreSQL para Supabase (Etapa 1)
-- Ejecutar este script completo una sola vez en: Supabase Dashboard > SQL Editor
-- ============================================================================

-- Extensiones necesarias
create extension if not exists pgcrypto;
create extension if not exists btree_gist;

-- Función reutilizable para actualizar updated_at
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 1. Perfiles de usuario vinculados a auth.users (Supabase Auth)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text not null,
  phone text unique,
  role text not null default 'client' check (role in ('admin', 'worker', 'client')),
  notes text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- 2. Vehículos asociados a clientes
create table if not exists public.vehicles (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete cascade,
  vehicle_type text not null check (vehicle_type in ('auto', 'moto', 'utilitario')),
  brand text not null,
  model text not null,
  plate text not null,
  color text,
  created_at timestamptz not null default now(),
  unique (client_id, plate)
);

create index if not exists idx_vehicles_client_id on public.vehicles(client_id);

-- 3. Catálogo de servicios configurables (sin precios inventados)
create table if not exists public.services (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text not null check (category in ('auto', 'tapizado', 'moto')),
  description text,
  duration_minutes integer not null check (duration_minutes > 0 and duration_minutes <= 480),
  price numeric(12, 2) check (price is null or price >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_services_updated_at on public.services;
create trigger trg_services_updated_at
  before update on public.services
  for each row execute function public.set_updated_at();

-- 4. Configuración general del negocio (fila única)
create table if not exists public.business_settings (
  id integer primary key default 1 check (id = 1),
  business_name text not null default 'Lavadero',
  wash_bays_count integer not null default 1 check (wash_bays_count >= 1 and wash_bays_count <= 20),
  slot_step_minutes integer not null default 30 check (slot_step_minutes in (15, 20, 30, 60)),
  timezone text not null default 'America/Argentina/Buenos_Aires',
  logo_url text,
  primary_color text not null default '#2563EB',
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_business_settings_updated_at on public.business_settings;
create trigger trg_business_settings_updated_at
  before update on public.business_settings
  for each row execute function public.set_updated_at();

-- 5. Horarios semanales de atención (0 = Domingo ... 6 = Sábado)
create table if not exists public.business_hours (
  day_of_week integer primary key check (day_of_week >= 0 and day_of_week <= 6),
  is_open boolean not null default false,
  open_time time,
  close_time time,
  updated_at timestamptz not null default now(),
  check (
    (is_open = false)
    or (is_open = true and open_time is not null and close_time is not null and close_time > open_time)
  )
);

drop trigger if exists trg_business_hours_updated_at on public.business_hours;
create trigger trg_business_hours_updated_at
  before update on public.business_hours
  for each row execute function public.set_updated_at();

-- 6. Reservas y órdenes de trabajo con bloqueo atómico anti-superposición
create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete restrict,
  vehicle_id uuid not null references public.vehicles(id) on delete restrict,
  service_id uuid not null references public.services(id) on delete restrict,
  assigned_worker_id uuid references public.profiles(id) on delete set null,
  bay_number integer not null default 1 check (bay_number >= 1),
  start_at timestamptz not null,
  end_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'in_progress', 'completed', 'cancelled')),
  total_price numeric(12, 2),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_at > start_at)
);

-- Impide físicamente reservas superpuestas no canceladas en la misma boca de lavado
alter table public.bookings
  drop constraint if exists bookings_no_overlap_per_bay;

alter table public.bookings
  add constraint bookings_no_overlap_per_bay
  exclude using gist (
    bay_number with =,
    tstzrange(start_at, end_at, '[)') with &&
  )
  where (status <> 'cancelled');

create index if not exists idx_bookings_start_at on public.bookings(start_at);
create index if not exists idx_bookings_client_id on public.bookings(client_id);
create index if not exists idx_bookings_status on public.bookings(status);

drop trigger if exists trg_bookings_updated_at on public.bookings;
create trigger trg_bookings_updated_at
  before update on public.bookings
  for each row execute function public.set_updated_at();

-- 7. Pagos (preparado para caja manual en Etapa 2 y Mercado Pago en Etapa 3)
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  amount numeric(12, 2) not null check (amount >= 0),
  method text not null check (method in ('cash', 'transfer', 'card', 'mercadopago')),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'refunded')),
  external_reference text,
  mp_preference_id text,
  mp_payment_id text,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_payments_booking_id on public.payments(booking_id);

-- 8. Registro de auditoría de operaciones importantes
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_logs_created_at on public.audit_logs(created_at desc);

-- ============================================================================
-- Semillas iniciales (sin precios ni horarios inventados)
-- ============================================================================

insert into public.business_settings (id, business_name, wash_bays_count, slot_step_minutes)
values (1, 'Lavadero', 1, 30)
on conflict (id) do nothing;

insert into public.business_hours (day_of_week, is_open, open_time, close_time)
values
  (0, false, null, null),
  (1, false, null, null),
  (2, false, null, null),
  (3, false, null, null),
  (4, false, null, null),
  (5, false, null, null),
  (6, false, null, null)
on conflict (day_of_week) do nothing;

insert into public.services (name, category, description, duration_minutes, price, is_active)
select v.name, v.category, v.description, v.duration_minutes, v.price::numeric(12,2), true
from (
  values
    ('Lavado de autos', 'auto', 'Lavado exterior, secado y aspirado interior estándar.', 60, null),
    ('Limpieza de tapizados', 'tapizado', 'Limpieza profunda de asientos y alfombras.', 120, null),
    ('Lavado de motos', 'moto', 'Lavado detallado de carrocería, llantas y transmisión.', 40, null)
) as v(name, category, description, duration_minutes, price)
where not exists (select 1 from public.services);

-- ============================================================================
-- Row Level Security (RLS) - Defensa en profundidad
-- ============================================================================

create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles where id = auth.uid();
$$;

alter table public.profiles enable row level security;
alter table public.vehicles enable row level security;
alter table public.services enable row level security;
alter table public.business_settings enable row level security;
alter table public.business_hours enable row level security;
alter table public.bookings enable row level security;
alter table public.payments enable row level security;
alter table public.audit_logs enable row level security;

-- Profiles
drop policy if exists "profiles_select_own_or_staff" on public.profiles;
create policy "profiles_select_own_or_staff" on public.profiles
  for select using (
    id = auth.uid() or public.current_user_role() in ('admin', 'worker')
  );

drop policy if exists "profiles_update_own_non_role" on public.profiles;
create policy "profiles_update_own_non_role" on public.profiles
  for update using (id = auth.uid() or public.current_user_role() = 'admin');

-- Vehicles
drop policy if exists "vehicles_select_own_or_staff" on public.vehicles;
create policy "vehicles_select_own_or_staff" on public.vehicles
  for select using (
    client_id = auth.uid() or public.current_user_role() in ('admin', 'worker')
  );

drop policy if exists "vehicles_insert_own_or_staff" on public.vehicles;
create policy "vehicles_insert_own_or_staff" on public.vehicles
  for insert with check (
    client_id = auth.uid() or public.current_user_role() in ('admin', 'worker')
  );

drop policy if exists "vehicles_delete_own_or_admin" on public.vehicles;
create policy "vehicles_delete_own_or_admin" on public.vehicles
  for delete using (
    client_id = auth.uid() or public.current_user_role() = 'admin'
  );

-- Services / Settings / Hours (lectura pública de catálogo y configuración básica)
drop policy if exists "services_select_all" on public.services;
create policy "services_select_all" on public.services
  for select using (true);

drop policy if exists "services_admin_write" on public.services;
create policy "services_admin_write" on public.services
  for all using (public.current_user_role() = 'admin');

drop policy if exists "settings_select_all" on public.business_settings;
create policy "settings_select_all" on public.business_settings
  for select using (true);

drop policy if exists "settings_admin_write" on public.business_settings;
create policy "settings_admin_write" on public.business_settings
  for all using (public.current_user_role() = 'admin');

drop policy if exists "hours_select_all" on public.business_hours;
create policy "hours_select_all" on public.business_hours
  for select using (true);

drop policy if exists "hours_admin_write" on public.business_hours;
create policy "hours_admin_write" on public.business_hours
  for all using (public.current_user_role() = 'admin');

-- Bookings
drop policy if exists "bookings_select_own_or_staff" on public.bookings;
create policy "bookings_select_own_or_staff" on public.bookings
  for select using (
    client_id = auth.uid() or public.current_user_role() in ('admin', 'worker')
  );

drop policy if exists "bookings_insert_own_or_staff" on public.bookings;
create policy "bookings_insert_own_or_staff" on public.bookings
  for insert with check (
    client_id = auth.uid() or public.current_user_role() in ('admin', 'worker')
  );

drop policy if exists "bookings_update_staff_or_cancel_own" on public.bookings;
create policy "bookings_update_staff_or_cancel_own" on public.bookings
  for update using (
    client_id = auth.uid() or public.current_user_role() in ('admin', 'worker')
  );

-- Payments & Audit Logs
drop policy if exists "payments_select_own_or_admin" on public.payments;
create policy "payments_select_own_or_admin" on public.payments
  for select using (
    public.current_user_role() in ('admin', 'worker')
    or exists (
      select 1 from public.bookings b
      where b.id = payments.booking_id and b.client_id = auth.uid()
    )
  );

drop policy if exists "audit_logs_select_admin" on public.audit_logs;
create policy "audit_logs_select_admin" on public.audit_logs
  for select using (public.current_user_role() = 'admin');
