-- ============================================================
-- G LED — Controle de Estoque
-- Script de criação do banco de dados no Supabase
-- ============================================================
-- Como usar:
-- 1. Crie um projeto em https://supabase.com (gratuito)
-- 2. No painel do projeto, vá em "SQL Editor" → "New query"
-- 3. Cole este arquivo inteiro e clique em "Run"
-- ============================================================

-- Tabela única no formato chave/valor.
-- Cada "chave" corresponde a um conjunto de dados do sistema:
--   inventory-items, events, notices, calendar-notes,
--   team-members, vehicles, maintenance, travel-items
-- O "value" guarda o conteúdo inteiro (lista de itens, eventos, etc.)
-- em formato JSON, exatamente como o aplicativo já organiza os dados
-- internamente. Isso preserva 100% da estrutura de dados já usada
-- pelo sistema, sem precisar redesenhar telas ou funções.
create table if not exists public.app_data (
  key        text primary key,
  value      jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Mantém "updated_at" sempre atualizado a cada gravação
create or replace function public.set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists trg_app_data_updated_at on public.app_data;
create trigger trg_app_data_updated_at
  before update on public.app_data
  for each row
  execute function public.set_updated_at();

-- ============================================================
-- Segurança (Row Level Security)
-- ============================================================
-- Este sistema usa uma senha própria dentro do próprio app
-- (tela de "Editar" com senha) para controlar quem cadastra/edita/exclui,
-- e não um login individual por pessoa. Por isso, as regras abaixo liberam
-- leitura e escrita para quem tiver a "anon key" pública do projeto
-- (que fica no site, e não é secreta — ver .env.example).
--
-- Isso é equivalente ao nível de segurança que o sistema já tinha antes
-- (uma senha compartilhada pela equipe). Se no futuro for necessário um
-- login individual de verdade (Supabase Auth), essas políticas podem ser
-- trocadas para exigir "authenticated" em vez de liberar para todos.

alter table public.app_data enable row level security;

drop policy if exists "app_data_select_all" on public.app_data;
create policy "app_data_select_all"
  on public.app_data
  for select
  using (true);

drop policy if exists "app_data_insert_all" on public.app_data;
create policy "app_data_insert_all"
  on public.app_data
  for insert
  with check (true);

drop policy if exists "app_data_update_all" on public.app_data;
create policy "app_data_update_all"
  on public.app_data
  for update
  using (true)
  with check (true);

drop policy if exists "app_data_delete_all" on public.app_data;
create policy "app_data_delete_all"
  on public.app_data
  for delete
  using (true);

-- ============================================================
-- Linhas iniciais (opcional, mas recomendado)
-- ============================================================
-- Garante que o app encontre cada chave já na primeira vez que
-- alguém abrir o site, mesmo antes de qualquer cadastro.
insert into public.app_data (key, value) values
  ('inventory-items', '[]'::jsonb),
  ('events',           '[]'::jsonb),
  ('notices',          '[]'::jsonb),
  ('calendar-notes',   '{}'::jsonb),
  ('team-members',     '[]'::jsonb),
  ('vehicles',         '[]'::jsonb),
  ('maintenance',      '[]'::jsonb),
  ('travel-items',     '[]'::jsonb)
on conflict (key) do nothing;
