-- Aba "Planos": sonhos, cofres e previsão.
-- Rode uma vez no Supabase: SQL Editor -> New query -> colar -> Run.
-- Não apaga nem altera nenhum dado existente.
begin;

create table if not exists public.sonhos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nome text not null,
  nota text,
  meta_id uuid references public.metas(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.cofres (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nome text not null,
  meta_id uuid references public.metas(id) on delete set null,
  saldo_inicial numeric(14,2) not null default 0,
  ativo boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.previsao (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nome text not null,
  tipo text not null check (tipo in ('entrada','saida')),
  valor numeric(14,2) not null check (valor >= 0),
  inicio date not null,
  meses int check (meses is null or meses > 0),
  ativo boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.lancamentos
  add column if not exists cofre_id uuid references public.cofres(id) on delete restrict;

do $$
declare t text;
begin
  foreach t in array array['sonhos','cofres','previsao'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists dono on public.%I', t);
    execute format('create policy dono on public.%I for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

commit;
