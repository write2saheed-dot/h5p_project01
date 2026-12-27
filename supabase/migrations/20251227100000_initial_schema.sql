-- H5P learning hub: profiles, courses, assignments, attempts

create extension if not exists "pgcrypto";

create type public.user_role as enum ('learner', 'reporter', 'admin');

create type public.assignment_status as enum ('assigned', 'in_progress', 'completed');

-- ---------------------------------------------------------------------------
-- profiles (1:1 with auth.users)
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  display_name text,
  role public.user_role not null default 'learner',
  created_at timestamptz not null default now()
);

create index profiles_email_idx on public.profiles (lower(email));

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  normalized_email text;
begin
  normalized_email := lower(trim(new.email));
  insert into public.profiles (id, email, display_name)
  values (
    new.id,
    normalized_email,
    coalesce(new.raw_user_meta_data ->> 'display_name', split_part(normalized_email, '@', 1))
  )
  on conflict (id) do update
  set email = excluded.email;

  update public.course_assignments ca
  set user_id = new.id
  where ca.user_id is null
    and lower(ca.email) = normalized_email;

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- courses
-- ---------------------------------------------------------------------------

create table public.courses (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  h5p_content_id text not null,
  path text not null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- course reporters (who may view reports / assign learners)
-- ---------------------------------------------------------------------------

create table public.course_reporters (
  course_id uuid not null references public.courses (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  primary key (course_id, user_id)
);

-- ---------------------------------------------------------------------------
-- assignments (email-first; user_id filled on first login)
-- ---------------------------------------------------------------------------

create table public.course_assignments (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses (id) on delete cascade,
  email text not null,
  user_id uuid references public.profiles (id) on delete set null,
  assigned_by uuid references public.profiles (id) on delete set null,
  assigned_at timestamptz not null default now(),
  due_at timestamptz,
  status public.assignment_status not null default 'assigned',
  constraint course_assignments_email_lowercase check (email = lower(email)),
  unique (course_id, email)
);

create index course_assignments_user_id_idx on public.course_assignments (user_id);

-- ---------------------------------------------------------------------------
-- attempts (one row per user per course, upserted on completion)
-- ---------------------------------------------------------------------------

create table public.course_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  course_id uuid not null references public.courses (id) on delete cascade,
  score numeric,
  max_score numeric,
  completed boolean not null default false,
  success boolean,
  opened_at timestamptz,
  finished_at timestamptz,
  raw_xapi jsonb,
  updated_at timestamptz not null default now(),
  unique (user_id, course_id)
);

-- ---------------------------------------------------------------------------
-- seed courses (slug = HTML basename; h5p_content_id matches H5P player id)
-- ---------------------------------------------------------------------------

insert into public.courses (slug, title, h5p_content_id, path) values
  ('mass-weight-and-density', 'Mass Weight and Density', 'mass-weight-and-density', './mass-weight-and-density.html'),
  ('force-and-motion', 'Force and Motion', 'force-and-motion', './force-and-motion.html'),
  ('energy-work-and-power', 'Energy Work and Power', 'energy-work-and-power', './energy-work-and-power.html'),
  ('moments-and-centre-of-mass', 'Moments and Centre of Mass', 'moments-and-centre-of-mass', './moments-and-centre-of-mass.html'),
  ('heat-transfer', 'Heat Transfer', 'heat-transfer', './heat-transfer.html'),
  ('waves-and-light', 'Waves and Light', 'waves-and-light', './waves-and-light.html'),
  ('lenses-and-optics', 'Lenses and Optics', 'lenses-and-optics', './lenses-and-optics.html'),
  ('electromagnetic-spectrum', 'Electromagnetic Spectrum', 'electromagnetic-spectrum', './electromagnetic-spectrum.html'),
  ('electricity', 'Electricity', 'electricity', './electricity.html'),
  ('magnetism-and-electromagnetism', 'Magnetism and Electromagnetism', 'magnetism-and-electromagnetism', './magnetism-and-electromagnetism.html'),
  ('electromagnetic-induction', 'Electromagnetic Induction', 'electromagnetic-induction', './electromagnetic-induction.html'),
  ('static-electricity-and-electric-fields', 'Static Electricity and Electric Fields', 'static-electricity-and-electric-fields', './static-electricity-and-electric-fields.html'),
  ('energy-resources', 'Energy Resources', 'energy-resources', './energy-resources.html'),
  ('radioactivity', 'Radioactivity', 'radioactivity', './radioactivity.html'),
  ('states-of-matter', 'States of Matter', 'states-of-matter', './states-of-matter.html'),
  ('solar-system-and-universe', 'Solar System and Universe', 'solar-system-and-universe', './solar-system-and-universe.html');

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.courses enable row level security;
alter table public.course_reporters enable row level security;
alter table public.course_assignments enable row level security;
alter table public.course_attempts enable row level security;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin'
  );
$$;

create or replace function public.is_reporter_or_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role in ('reporter', 'admin')
  );
$$;

create policy "profiles_select_own"
  on public.profiles for select
  to authenticated
  using (id = auth.uid() or public.is_admin());

create policy "profiles_update_own_display_name"
  on public.profiles for update
  to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

create policy "courses_select_authenticated"
  on public.courses for select
  to authenticated
  using (true);

create policy "course_assignments_select_own"
  on public.course_assignments for select
  to authenticated
  using (
    user_id = auth.uid()
    or lower(email) = (select lower(email) from public.profiles where id = auth.uid())
    or public.is_reporter_or_admin()
  );

create policy "course_attempts_select_own"
  on public.course_attempts for select
  to authenticated
  using (user_id = auth.uid() or public.is_reporter_or_admin());

create policy "course_reporters_select_reporter"
  on public.course_reporters for select
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- Promote your first staff account after signup:
-- update public.profiles set role = 'admin' where email = 'you@school.example';